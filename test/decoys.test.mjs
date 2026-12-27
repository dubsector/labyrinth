// What the trap answers with. Every decoy has to match its name, repeat
// nothing it was sent, and hold nothing anyone could use. The last test here
// checks that over every body the trap can make.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { labyrinth, isBait, mazeSteps } from "../src/trap.js";
import { TIP, ORIG, LISTED, LISTED_INSIDE, listing, escapeHtml, turnWorld, writtenAt, dayOf, clockOf } from "../src/decoys.js";
import { faults } from "./lint.mjs";

// At this delay every pause rounds to nothing, so a decoy arrives at once.
const AT_ONCE = 0.2;
const CLIENT = "203.0.113.9";
const SITE = "https://site.test";

// Ask the trap for a path as a scanner would, and read the whole answer.
async function ask(path, { ip = CLIENT, method = "GET", headers = {}, ...options } = {}) {
  let hit = null;
  const request = new Request(SITE + path, { method, headers: { "cf-connecting-ip": ip, ...headers } });
  const res = labyrinth(request, { delayMs: AT_ONCE, maxMs: 5, ...options, onHit: (h) => (hit = h) });
  if (!res) return null;
  const bytes = await res.arrayBuffer().then((all) => new Uint8Array(all), () => new Uint8Array(0));
  return { path, status: res.status, headers: res.headers, type: res.headers.get("content-type"), bytes, text: new TextDecoder().decode(bytes), kind: hit ? hit.kind : null, hit };
}
const kindOf = async (path, options) => {
  const decoy = await ask(path, options);
  return decoy && decoy.kind;
};

const unescapeHtml = (text) => text.replace(/&(amp|lt|gt|quot|#39);/g, (all, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name]);
// The rows of a folder listing: its one folder and its files.
function rowsOf(page) {
  const rows = [...page.text.matchAll(/<a href="([^"]*)">([^<]*)<\/a> +(\d\d-[A-Z][a-z]{2}-\d{4} \d\d:\d\d) +(\d+|-)\r\n/g)].map((m) => ({
    href: unescapeHtml(m[1]),
    // Where a client that follows the link ends up.
    path: new URL(unescapeHtml(m[1]), SITE + page.path).pathname,
    name: m[2],
    time: m[3],
    size: m[4],
  }));
  return { folders: rows.filter((r) => r.name.endsWith("/")), files: rows.filter((r) => !r.name.endsWith("/")) };
}

// What scanners for AI tools ask for: settings files, then servers.
const AI_FILES = ["/mcp.json", "/.mcp.json", "/.cursor/mcp.json", "/.vscode/mcp.json", "/.claude.json", "/.claude/settings.json", "/.claude/settings.local.json", "/claude_desktop_config.json", "/.continue/config.json", "/app/.cursor/mcp.json", "/.cursor/mcp.json.bak", "/.codex/config.toml", "/.aider.conf.yml"];
const AI_SERVERS = ["/mcp", "/mcp/", "/api/mcp", "/v1/mcp", "/mcp/sse", "/sse", "/v1/models", "/openai/v1/models", "/api/v1/models", "/api/tags", "/api/version", "/api/ps", "/ollama/api/tags", "/graphql", "/api/graphql", "/graphiql"];
const AI_PATHS = AI_FILES.concat(AI_SERVERS);

test("scanners for AI tools get settings files and servers of the right kind", async () => {
  for (const path of AI_FILES) {
    const d = await ask(path);
    if (/toml|aider/.test(path)) assert.match(d.text, /^# Written by the deploy job/);
    else assert.equal(typeof JSON.parse(d.text), "object", path);
    // A command in one of these would be run by whatever loads it.
    assert.ok(!/"?(command|args)"?\s*[:=]/.test(d.text), path);
  }
  assert.ok(JSON.parse((await ask("/.vscode/mcp.json")).text).servers);
  assert.ok(JSON.parse((await ask("/.cursor/mcp.json")).text).mcpServers);
  for (const path of ["/sse", "/mcp"]) {
    const d = await ask(path);
    assert.match(d.type, /^text\/event-stream/);
    assert.match(d.text, /^event: endpoint\ndata: \/messages\?sessionId=[0-9a-f]{16}\n\n(: ping\n\n)+$/);
  }
  assert.equal(JSON.parse((await ask("/v1/models")).text).data.length, 4);
  assert.equal(JSON.parse((await ask("/api/tags")).text).models.length, 3);
  assert.deepEqual([(await ask("/graphql")).status, (await ask("/v1/models")).status], [400, 200]);
  // Asked for by a page of the site itself, it is a mistake and not a probe.
  for (const path of AI_SERVERS) assert.equal(await ask(path, { headers: { "sec-fetch-site": "same-origin" } }), null, path);
  for (const path of ["/messages", "/models", "/api", "/version", "/tags", "/mcp-guide", "/blog/graphql", "/.well-known/mcp.json", "/.claude/other"]) assert.equal(isBait(path), false, path);
});

test("a path is a file or a folder by its name", async () => {
  const table = [
    // The four that used to come back as a folder listing.
    ["/.env.production", "env"],
    ["/.env.development", "env"],
    ["/.env.staging", "env"],
    ["/.env.example", "env"],
    ["/.env", "env"],
    ["/.env.local", "env"],
    ["/.env.bak", "env"],
    ["/api/.env.production", "env"],
    // Names of eight characters after the dot, also listed as folders before.
    ["/.htpasswd", "key"],
    ["/.htaccess", "key"],
    ["/admin/archive.tar.gz", "tar"],
    ["/admin", "index"],
    ["/admin/", "index"],
    ["/admin/config/", "index"],
    // Hidden folders are folders, with or without the slash.
    ["/.aws", "index"],
    ["/.aws/", "index"],
    ["/.ssh", "index"],
    ["/.vscode", "index"],
    ["/.aws/credentials", "env"],
    ["/.aws/config", "env"],
    ["/.ssh/id_rsa", "key"],
    ["/.ssh/known_hosts", "key"],
    ["/.ssh/authorized_keys", "key"],
    ["/admin/README", "note"],
    ["/admin/HANDOVER", "note"],
    ["/secrets", "index"],
    ["/credentials", "env"],
  ];
  for (const [path, kind] of table) assert.equal(await kindOf(path), kind, path);
  assert.deepEqual(["/admin/", "/admin/config/", "/admin/config/.env.production", "/admin/config/backup/README.txt", "/.env.staging"].map(mazeSteps), [0, 1, 1, 2, 0]);
});

test("each kind of file is what its name says", async () => {
  for (const path of ["/backup.sql", "/dump.sql", "/x.sql", "/admin/export.dump", "/database.sql.bak"]) {
    const d = await ask(path);
    assert.equal(d.kind, "sql", path);
    assert.match(d.type, /^text\/plain/);
    assert.ok(d.text.startsWith("-- "), path);
    assert.match(d.text, /\nCREATE TABLE `users` \(\n/);
    const rows = d.text.match(/^INSERT INTO `users` VALUES \(\d+,'[A-Za-z]+','[a-z]+@example\.com','changeme','\d{4}-\d\d-\d\d \d\d:\d\d:\d\d'\);$/gm) || [];
    assert.ok(rows.length >= 4 && rows.length <= 8, path);
    assert.match(d.text, /\n-- Dump completed on \d{4}-\d\d-\d\d [ \d]\d:\d\d:\d\d\n$/);
  }
  for (const path of ["/credentials.json", "/.docker/config.json", "/secrets.json.old", "/config/secrets.json"]) {
    const d = await ask(path);
    assert.equal(d.kind, "json", path);
    assert.match(d.type, /^application\/json/);
    const doc = JSON.parse(d.text);
    assert.deepEqual([doc.username, doc.password, doc.token], ["app", "changeme", "0".repeat(40)], path);
  }
  // Whoever asks for settings gets settings, with the same words in them.
  for (const path of ["/config.json", "/settings.json.old", "/api/config.json"]) {
    const d = await ask(path);
    assert.equal(d.kind, "settings", path);
    assert.match(d.type, /^application\/json/);
    const doc = JSON.parse(d.text);
    assert.deepEqual([doc.name, doc.database.password, doc.mail.host, doc.username, doc.token], ["app", "changeme", "smtp.example.com", undefined, undefined], path);
  }
  assert.equal(JSON.parse((await ask("/.vscode/sftp.json")).text).password, "changeme");
  for (const path of ["/database.yml", "/config.yaml", "/secrets.yml", "/admin/docker-compose.yml", "/settings.yml.bak"]) {
    const d = await ask(path);
    assert.equal(d.kind, "yml", path);
    const lines = d.text.split("\n").filter(Boolean);
    assert.ok(lines[0].startsWith("# "), path);
    for (const line of lines.slice(1)) assert.match(line, /^ *[a-z_]+:( \S+)?$/, `${path}: ${line}`);
    assert.match(d.text, /\n  host: 127\.0\.0\.1\n/);
    assert.match(d.text, /\n  username: app\n  password: changeme\n/);
  }
  for (const path of ["/config.php", "/wp-config.php", "/wp-config.php.bak", "/wp-config.php.old", "/wp-config.php.save", "/wp-config.php.txt", "/admin/index.php", "/config.php.bak", "/phpmyadmin/index.php"]) {
    const d = await ask(path);
    assert.equal(d.kind, "php", path);
    assert.ok(d.text.startsWith("<?php\n"), path);
    assert.match(d.text, /\ndefine\( ?'DB_PASSWORD', 'changeme' ?\);\n/, path);
    assert.equal(/wp-config/.test(path), d.text.includes("$table_prefix"), path);
  }
  for (const path of ["/.env", "/.env.production", "/.env.staging", "/api/.env", "/admin/prod.env", "/.env.bak", "/invoices.bak", "/admin/server.properties"]) {
    const d = await ask(path);
    assert.equal(d.kind, "env", path);
    const lines = d.text.split("\n").filter(Boolean);
    assert.ok(lines[0].startsWith("# "), path);
    for (const line of lines.slice(1)) assert.match(line, /^[A-Z][A-Z0-9_]*=\S*$/, `${path}: ${line}`);
    assert.ok(lines.length > 20, path);
    // The bucket is one nobody can register; the two Stripe placeholders are as they always were.
    assert.ok(d.text.includes("\nAWS_BUCKET=amzn-s3-demo-bucket\n") && !d.text.includes("example-bucket"), path);
    assert.ok(d.text.includes("\nSTRIPE_KEY=pk_live_EXAMPLE_not_a_real_key\nSTRIPE_SECRET=sk_live_EXAMPLE_not_a_real_key\n"), path);
  }
  // The name says which environment it is.
  const env = async (path) => (await ask(path)).text.match(/^APP_ENV=(\w+)\nAPP_DEBUG=(\w+)\n/m).slice(1, 3).join(" ");
  assert.equal(await env("/.env"), "production false");
  assert.equal(await env("/.env.production"), "production false");
  assert.equal(await env("/.env.example"), "production false");
  assert.equal(await env("/.env.staging"), "staging false");
  assert.equal(await env("/.env.development"), "local true");
  assert.equal(await env("/.env.local"), "local true");
  assert.equal(await env("/.env.testing"), "testing true");

  // WordPress's front doors: its maintenance page, and never anything to type into.
  const pages = [];
  for (const path of ["/wp-login.php", "/blog/wp-login.php", "/wp-admin", "/wp-admin/", "/wp-admin/admin-ajax.php", "/wp-admin/install.php", "/wp-admin/css/", "/wp-admin/.env"]) {
    const d = await ask(path);
    assert.equal(d.kind, "html", path);
    assert.match(d.type, /^text\/html/);
    assert.ok(d.text.includes("Briefly unavailable for scheduled maintenance. Check back in a minute."), path);
    assert.ok(!/<(form|input|button|select|textarea)\b/i.test(d.text), path);
    pages.push(d.text);
  }
  assert.equal(new Set(pages).size, 1, "in maintenance WordPress says the same thing at every address");
  for (const path of ["/xmlrpc.php", "/blog/xmlrpc.php"]) {
    const d = await ask(path);
    assert.deepEqual([d.kind, d.text, d.type], ["html", "XML-RPC server accepts POST requests only.", "text/plain; charset=utf-8"], path);
  }

  for (const path of ["/admin/README.txt", "/admin/README.md", "/admin/HANDOVER.md", "/admin/notes.md", "/admin/todo.txt", "/admin/CHANGELOG.md", "/passwords.txt", "/secrets.txt"]) {
    const d = await ask(path);
    assert.equal(d.kind, "note", path);
    assert.match(d.text, /\b(was|were)\b/, path);
    assert.equal(d.text.startsWith("# "), path.endsWith(".md"), path);
  }
  // Keys and password files: a line or two saying the file was emptied, each kind its own.
  const emptied = [];
  for (const path of ["/id_rsa", "/id_dsa", "/id_ecdsa", "/id_ed25519", "/id_rsa.pub", "/.ssh/authorized_keys", "/.ssh/known_hosts", "/.htpasswd", "/.htaccess", "/.netrc", "/.pgpass", "/.npmrc", "/admin/server.pem", "/admin/site.crt", "/admin/store.p12"]) {
    const d = await ask(path);
    assert.equal(d.kind, "key", path);
    const lines = d.text.split("\n").filter(Boolean);
    assert.ok(lines.length >= 1 && lines.length <= 2 && lines.every((line) => /^[#;] /.test(line)), path);
    emptied.push(d.text.replace(/\d/g, "0"));
  }
  assert.equal(new Set(emptied).size, emptied.length, "each kind of key file says something different");
});

test("different paths get different bodies, and the same path the same one", async () => {
  const paths = [
    "/.env", "/.env.production", "/.env.development", "/.env.staging", "/.env.example", "/.env.local", "/.env.bak", "/api/.env", "/app/.env.production",
    "/id_rsa", "/id_ed25519", "/id_rsa.pub", "/.ssh/id_rsa", "/.ssh/authorized_keys", "/.htpasswd", "/.netrc", "/.pgpass", "/.npmrc",
    "/backup.sql", "/dump.sql", "/database.sql", "/old/backup.sql", "/backup.sql.gz", "/db.sql.gz", "/backup.zip", "/site.zip",
    "/config.php", "/admin/config.php", "/wp-config.php", "/wp-config.php.bak",
    "/config.json", "/credentials.json", "/database.yml", "/secrets.yml", "/config.yaml",
    "/admin/README.txt", "/vendor/README.txt", "/admin/HANDOVER.md", "/admin/notes.md", "/passwords.txt",
    "/backup.tar.gz", "/invoices.bak", "/.aws/credentials",
    "/wp-login.php", "/xmlrpc.php", "/.git/HEAD", "/.git/config", "/.git/", "/admin/", "/admin/config/", "/vendor/",
  ];
  assert.ok(paths.length >= 40 && new Set(paths).size === paths.length);
  const first = [];
  for (const path of paths) first.push(Buffer.from((await ask(path)).bytes).toString("latin1"));
  assert.equal(new Set(first).size, paths.length, "no two of these share a body");
  // Asked again, by the same client, each says exactly what it said before.
  for (let i = 0; i < paths.length; i++) assert.equal(Buffer.from((await ask(paths[i])).bytes).toString("latin1"), first[i], paths[i]);
  // Capitals do not make it another file.
  assert.equal((await ask("/Backup.SQL")).text, (await ask("/backup.sql")).text);
  // Only a listing depends on who asks.
  for (const path of paths.filter((p) => !p.endsWith("/"))) assert.equal(Buffer.from((await ask(path, { ip: "198.51.100.200" })).bytes).toString("latin1"), first[paths.indexOf(path)], path);
});

test("a decoy's dates are worked out by hand, and agree with the calendar", async () => {
  // Every day from 1970 to past 2100, each at a different time of day: leap
  // years, the century that is one (2000) and the century that is not (2100).
  for (let day = 0; day < 48000; day++) {
    const seconds = day * 86400 + ((day * 7919) % 86400);
    assert.equal(`${dayOf(seconds)}T${clockOf(seconds)}.000Z`, new Date(seconds * 1000).toISOString());
  }
  for (const [seconds, iso] of [[0, "1970-01-01T00:00:00"], [951782400, "2000-02-29T00:00:00"], [1709251199, "2024-02-29T23:59:59"], [1796083199, "2026-11-30T23:59:59"], [4107542400, "2100-03-01T00:00:00"]]) {
    assert.equal(`${dayOf(seconds)}T${clockOf(seconds)}`, iso);
  }
  // What a file says inside is the time its path gives it, and that time is
  // in the four hundred days up to a Monday no more than eight weeks ago.
  turnWorld(Date.now());
  const now = Date.now() / 1000;
  const paths = ["/.env", "/api/.env.staging", "/backup.sql", "/config.json", "/database.yml", "/config.php", "/wp-config.php.bak", "/admin/README.txt", "/admin/CHANGELOG.md", "/id_rsa", "/.htpasswd"];
  for (let i = 0; i < 300; i++) paths.push(`/admin/${i}/backup.sql`, `/vendor/${i}/.env`, `/x${i}/credentials.json`);
  for (const path of paths) {
    // The time goes with the lowercased path: capitals do not make another file.
    const when = writtenAt(path.toLowerCase());
    assert.ok(Number.isInteger(when) && when >= now - 463 * 86400 && when < now, path);
    const iso = new Date(when * 1000).toISOString();
    const body = (await ask(path)).text;
    assert.ok(body.includes(iso.slice(0, 10)), `${path}: ${iso}`);
    if (/\.(sql|json|yml|php|bak)$|\.env/.test(path)) assert.ok(body.includes(iso.slice(11, 19).replace(/^0/, " ")) || body.includes(iso.slice(11, 19)), `${path}: ${iso}`);
  }
  assert.equal(writtenAt("/backup.sql"), writtenAt("/backup.sql"));
  assert.equal(new Set(paths.map((path) => writtenAt(path.toLowerCase()))).size, paths.length, "each path has a time of its own");
});

test("how long a file is depends on its name alone", async () => {
  // A listing gives each file's length without making the file, so the
  // length must not move with the folder or with the time inside.
  for (const name of [...LISTED, ...LISTED_INSIDE]) {
    const lengths = new Set();
    for (let i = 0; i < 40; i++) lengths.add((await ask(`/admin/${["app", "shop", "documentation", "old-web-application"][i % 4]}${i}/${name}`)).bytes.length);
    assert.equal(lengths.size, 1, name);
  }
});

test("the .git folder is one small repository, and nothing more", async () => {
  const reflog = `${"0".repeat(40)} ${TIP} deploy <deploy@example.com> 1796290887 +0000\tclone: from https://git.example.com/app.git\n`;
  const table = {
    HEAD: "ref: refs/heads/main\n",
    "refs/heads/main": `${TIP}\n`,
    "refs/remotes/origin/main": `${TIP}\n`,
    "refs/remotes/origin/HEAD": "ref: refs/remotes/origin/main\n",
    ORIG_HEAD: `${ORIG}\n`,
    FETCH_HEAD: `${TIP}\t\tbranch 'main' of https://git.example.com/app\n`,
    "packed-refs": `# pack-refs with: peeled fully-peeled sorted \n${TIP} refs/remotes/origin/main\n`,
    "logs/HEAD": reflog,
    "logs/refs/heads/main": reflog,
    "info/refs": `${TIP}\trefs/heads/main\n`,
    "objects/info/packs": "\n",
    description: "Unnamed repository; edit this file 'description' to name the repository.\n",
    "info/exclude":
      "# git ls-files --others --exclude-from=.git/info/exclude\n# Lines that start with '#' are comments.\n# For a project mostly in C, the following would be a good set of\n# exclude patterns (uncomment them if you want to use them):\n# *.[oa]\n# *~\n",
    COMMIT_EDITMSG: "release 2026.12\n",
    config:
      '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n[remote "origin"]\n\turl = https://git.example.com/app.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n',
  };
  const bodies = [];
  const folders = new Set(["", "objects", "refs", "objects/pack", "hooks", "refs/tags"]);
  for (const [name, body] of Object.entries(table)) {
    for (const root of ["/.git/", "/app/.git/"]) {
      // In its first week, before its log has grown (see world.test.mjs).
      const d = await ask(root + name, { now: Date.UTC(2026, 11, 1) });
      assert.deepEqual([d.status, d.kind, d.text, d.type], [200, "git", body, "application/octet-stream"], root + name);
      bodies.push(d.text);
    }
    // Every folder on the way to a file is a folder that exists.
    const parts = name.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  assert.equal((await ask("/.git/head")).text, table.HEAD, "as on a server that does not tell capitals apart");
  assert.equal(reflog.split("\n").length, 2, "one line");

  // Folders answer 403 with a short page, never a listing.
  for (const folder of folders) {
    for (const path of [`/.git/${folder}`, `/.git/${folder}/`].map((p) => p.replace("//", "/"))) {
      const d = await ask(path);
      assert.deepEqual([d.status, d.kind, d.type], [403, "git", "text/html; charset=utf-8"], path);
      assert.match(d.text, /<title>403 Forbidden<\/title>/);
      assert.ok(!/<a\b|Index of/i.test(d.text) && d.bytes.length < 200, path);
      assert.equal(d.headers.get("content-security-policy"), "default-src 'none'; sandbox");
      bodies.push(d.text);
    }
  }
  assert.equal((await ask("/.git")).status, 403);

  // Anything else is the site's own 404: no object, pack, hook or index, whatever its id.
  const nothing = [
    "/.git/index",
    "/.git/objects/ab/cdef0123456789abcdef0123456789abcdef01",
    `/.git/objects/${TIP.slice(0, 2)}/${TIP.slice(2)}`,
    `/.git/objects/${ORIG.slice(0, 2)}/${ORIG.slice(2)}`,
    "/.git/objects/00/00000000000000000000000000000000000000",
    `/.git/objects/pack/pack-${TIP}.pack`,
    `/.git/objects/pack/pack-${TIP}.idx`,
    "/.git/hooks/pre-commit.sample",
    "/.git/refs/heads/master",
    "/.git/refs/tags/v1.0",
    "/.git/refs/stash",
    "/.git/logs/refs/remotes/origin/HEAD",
    "/.git/shallow",
    "/.git/HEAD/",
    "/.git/config.bak",
    "/.git/.env",
    "/.git/backup.sql",
    "/.git/nothing/",
    "/.git/objects/ab/",
  ];
  for (const path of nothing) assert.equal(await ask(path), null, path);

  // Two ids, the same wherever they appear. The only other run of forty hex
  // digits is the forty zeros git itself opens a reflog with.
  const ids = new Set(bodies.flatMap((body) => body.match(/[0-9a-f]{40}/g) || []));
  assert.deepEqual([...ids].sort(), ["0".repeat(40), ORIG, TIP].sort());
  for (const id of [TIP, ORIG]) assert.ok(/^[0-9a-f]{40}$/.test(id) && new Set(id).size >= 8, "not all one digit");
  assert.notEqual(TIP, ORIG);
  for (const body of bodies) {
    if (body.includes("0".repeat(40))) assert.equal(body, reflog);
    assert.ok(!/[0-9a-f]{41}/.test(body));
    assert.ok(!/github|gitlab|bitbucket|codeberg|azure|amazonaws|google|microsoft/i.test(body));
  }

  // The config holds these keys and no others: git runs what some of its other settings name.
  const keys = [];
  let section = "";
  for (const line of table.config.split("\n").filter(Boolean)) {
    const head = line.match(/^\[(\w+)(?: "(\w+)")?\]$/);
    if (head) section = head[2] ? `${head[1]}.${head[2]}` : head[1];
    else keys.push(`${section}.${line.match(/^\t(\w+) = /)[1]}`);
  }
  assert.deepEqual(keys, ["core.repositoryformatversion", "core.filemode", "core.bare", "core.logallrefupdates", "remote.origin.url", "remote.origin.fetch", "branch.main.remote", "branch.main.merge"]);
});

test("a HEAD gets the decoy's headers at once and nothing else", async () => {
  const real = globalThis.setTimeout;
  for (const path of ["/.env", "/.env.production", "/backup.sql", "/.git/HEAD", "/.git/", "/admin/", "/wp-login.php", "/backup.zip", "/id_rsa"]) {
    const got = await ask(path);
    let hits = 0;
    let paced = 0;
    let timers = 0;
    globalThis.setTimeout = (...args) => (timers++, real(...args));
    let head;
    try {
      head = labyrinth(new Request(SITE + path, { method: "HEAD", headers: { "cf-connecting-ip": CLIENT } }), { delayMs: 60000, onHit: () => hits++, pace: () => (paced++, { delayMs: 60000 }) });
    } finally {
      globalThis.setTimeout = real;
    }
    assert.equal(head.status, got.status, path);
    assert.equal(head.status, path === "/.git/" ? 403 : 200, path);
    assert.equal(head.body, null, path);
    assert.equal(await head.text(), "");
    // Nothing is held open, paced or reported: the GET that follows is the probe.
    assert.deepEqual([hits, paced, timers], [0, 0, 0], path);
    // What the GET says about itself, and the length a server would give.
    for (const [name, value] of got.headers) assert.equal(head.headers.get(name), value, `${path} ${name}`);
    assert.equal(head.headers.get("content-length"), String(got.bytes.length), path);
    assert.equal(head.headers.get("cache-control"), "no-store, no-transform");
  }
  const head = (path, options) => labyrinth(new Request(SITE + path, { method: "HEAD" }), options);
  assert.equal(head("/about"), null);
  assert.equal(head("/.git/index"), null, "nothing there for a GET, nothing for a HEAD");
  assert.equal(head("/.env", { disabled: true }), null);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) assert.equal(labyrinth(new Request(`${SITE}/.env`, { method })), null, method);
});

test("the trap asks before it answers, when it is given someone to ask", async () => {
  const asked = [];
  let hits = 0;
  const options = { delayMs: AT_ONCE, allow: (what) => (asked.push(what), false), onHit: () => hits++ };
  assert.equal(labyrinth(new Request(`${SITE}/.env`), options), null);
  assert.equal(labyrinth(new Request(`${SITE}/admin/`, { method: "HEAD" }), options), null);
  assert.deepEqual(asked, [{ method: "GET", path: "/.env", kind: "env" }, { method: "HEAD", path: "/admin/", kind: "index" }]);
  assert.equal(hits, 0, "a refusal is not a probe");
  // Not asked about what is not bait, or what there is nothing to send for.
  assert.equal(labyrinth(new Request(`${SITE}/about`), options), null);
  assert.equal(labyrinth(new Request(`${SITE}/.git/index`), options), null);
  assert.equal(asked.length, 2);
  // Only a plain no is a no, and a broken hook does not stop the trap.
  for (const allow of [() => true, () => undefined, () => { throw new Error("broken"); }]) {
    const res = labyrinth(new Request(`${SITE}/.env`), { delayMs: AT_ONCE, allow });
    assert.equal(res.status, 200);
    await res.text();
  }
});

test("a folder listing shows what the trap serves, and the maze stays a line", async () => {
  const page = await ask("/admin/");
  assert.equal(page.kind, "index");
  assert.match(page.text, /^<html>\r\n<head><title>Index of \/admin\/<\/title><\/head>\r\n<body>\r\n<h1>Index of \/admin\/<\/h1><hr><pre><a href="\.\.\/">\.\.\/<\/a>\r\n/);
  const { folders, files } = rowsOf(page);
  assert.deepEqual([folders.length, files.length], [1, 5]);
  assert.deepEqual([folders[0].name, folders[0].path, folders[0].size], ["config/", "/admin/config/", "-"]);
  assert.deepEqual(files.map((f) => f.name), [...files.map((f) => f.name)].sort(), "in the order a server sorts them");

  // Each file is there when asked for, as long as the listing said and written when it said.
  const month = (m) => String(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m) + 1).padStart(2, "0");
  for (const file of files) {
    const got = await ask(file.path);
    assert.ok(got, file.path);
    assert.equal(String(got.bytes.length), file.size, file.path);
    const inside = got.text.match(/on (\d{4})-(\d\d)-(\d\d) at (\d\d:\d\d):\d\d UTC/) || got.text.match(/completed on (\d{4})-(\d\d)-(\d\d) ([ \d]\d:\d\d):\d\d/);
    const [day, mon, year, clock] = file.time.match(/^(\d\d)-(\w{3})-(\d{4}) (\d\d:\d\d)$/).slice(1);
    if (inside) assert.deepEqual([inside[1], inside[2], inside[3], inside[4].replace(" ", "0")], [year, month(mon), day, clock], file.path);
    else assert.ok(got.text.includes(`${year}-${month(mon)}-${day}`), file.path);
  }

  // The same again on a second look, with or without the closing slash.
  assert.equal((await ask("/admin/")).text, page.text);
  const open = await ask("/admin");
  assert.deepEqual(rowsOf(open).files.map((f) => [f.path, f.size, f.time]), files.map((f) => [f.path, f.size, f.time]));
  assert.equal(rowsOf(open).folders[0].path, "/admin/config/");

  // Which five differs between clients and between levels.
  const namesAt = async (path, ip) => rowsOf(await ask(path, { ip })).files.map((f) => f.name).join(" ");
  const byClient = new Set();
  for (let i = 1; i <= 20; i++) byClient.add(await namesAt("/admin/", `198.51.100.${i}`));
  assert.ok(byClient.size >= 10, `${byClient.size} different listings for 20 clients`);
  assert.equal(await namesAt("/vendor/", CLIENT), await namesAt("/admin/", CLIENT), "the level decides, not the name of the folder");

  // Walk the maze: one folder at every level, the same dead end for everyone.
  for (const ip of [CLIENT, "198.51.100.77", "2001:db8::7"]) {
    let path = "/admin/";
    const seen = new Set();
    for (let depth = 1; depth <= 12; depth++) {
      const here = rowsOf(await ask(path, { ip }));
      assert.equal(here.files.length, path.endsWith("/backup/") ? 8 : 5, path);
      assert.equal(mazeSteps(path), depth - 1, path);
      seen.add(here.files.map((f) => f.name).join(" "));
      for (const row of [...here.files, ...here.folders]) assert.ok(await ask(row.path, { ip }), row.path);
      if (depth === 12) assert.equal(here.folders.length, 0, "the dead end");
      else {
        assert.equal(here.folders.length, 1, path);
        path = here.folders[0].path;
      }
    }
    assert.equal(path, "/admin/config/backup/storage/private/secrets/db/old/data/admin/logs/tmp/");
    assert.ok(seen.size >= 6, `${seen.size} different listings on the way down`);
  }
  assert.equal(rowsOf(await ask("/admin/config/backup/", { maxDepth: 3 })).folders.length, 0, "the maze ends where it is told to");

  // Nothing is listed that would send a scanner after keys, password files or archives.
  const offered = new Set();
  for (let i = 0; i < 60; i++) for (const row of rowsOf(await ask(i % 2 ? "/admin/" : "/vendor/config/", { ip: `203.0.113.${i}` })).files) offered.add(row.name);
  assert.deepEqual([...offered].sort(), [...LISTED, ...LISTED_INSIDE].sort(), "every name comes up, and no other");
  for (const name of offered) assert.ok(!/id_(rsa|dsa|ecdsa|ed25519)|\.(pem|key|ppk|p12|pfx|htpasswd|netrc|pgpass|npmrc|zip|gz|tgz|tar|rar|7z)$/.test(name), name);

  // Every name has a generator of its own and is bait wherever it is listed.
  const kinds = { env: /^\.env/, sql: /\.sql$/, json: /\.json$/, settings: /^settings\.json$/, yml: /\.yml$/, php: /\.php\.bak$/, note: /\.(txt|md)$/ };
  for (const name of [...LISTED, ...LISTED_INSIDE]) {
    const kind = await kindOf(`/admin/${name}`);
    assert.ok(kinds[kind] && kinds[kind].test(name), `${name} is served as ${kind}`);
  }
  for (const name of LISTED) assert.ok(isBait(`/${name}`) && isBait(`/any/where/${name}`), name);

  // Where only some names are bait, only those are listed, and no folder that would lead nowhere.
  for (const [path, options] of [["/secrets", {}], ["/password", {}], ["/actuator/env", { isBait: (p) => p === "/actuator/env" }]]) {
    const here = rowsOf(await ask(path, options));
    assert.deepEqual([here.folders.length, here.files.length], [0, 5], path);
    for (const row of here.files) {
      assert.ok(LISTED.includes(row.name), row.name);
      assert.ok(await ask(row.path, options), row.path);
    }
  }
  // A scanner that names itself is trapped everywhere, so for it the maze goes on from anywhere.
  const marked = { headers: { "x-openhack-engagement": "e1" } };
  const anywhere = rowsOf(await ask("/some/page/", marked));
  assert.deepEqual([anywhere.folders.length, anywhere.files.length], [1, 5]);
  assert.ok(await ask(anywhere.folders[0].path, marked));
});

test("a path cannot put markup into a listing", async () => {
  // What is left of a listing once its own tags are taken out must hold no
  // tag, no quote, and no & that is not one of the five escapes.
  const clean = (html) => {
    const rest = html.replace(/<\/?(?:html|head|title|body|h1|hr|pre)>|<a href="[^"<>]*">|<\/a>/g, "");
    return !/[<>"]/.test(rest) && !/&(?!(?:amp|lt|gt|quot|#39);)/.test(html);
  };
  const hostile = ["/admin/<script>alert(1)</script>/", '/admin/"onmouseover="x/', "/admin/'x&y/", "/admin/--><b>/", "/admin/%22%3E%3Csvg%20onload=1%3E/", "/admin/&lt;script&gt;/", "/admin/</title><script>/", "/admin/x&amp;y", "/admin/'onclick='x", "/admin/a&b<c>d\"e'f", "/admin/javascript:alert(1)", "/admin/data:text/html,x", "/admin/https:"];
  // No server has a folder of that name, so the trap has nothing to say. Were it
  // asked all the same, the listing would show the path as it was sent.
  for (const raw of hostile) {
    assert.equal(await ask(raw), null, raw);
    const sent = new URL(SITE + raw).pathname;
    const base = sent.endsWith("/") ? sent : `${sent}/`;
    const page = { path: sent, text: listing(sent, { next: "config" }) };
    assert.ok(clean(page.text), raw);
    assert.ok(page.text.includes(`<title>Index of ${escapeHtml(base)}</title>`), raw);
    const rows = [...rowsOf(page).files, ...rowsOf(page).folders];
    assert.equal(rows.length, 6, raw);
    for (const row of rows) {
      assert.ok(row.path.startsWith(base), `${raw} -> ${row.path}`);
      // A name with a colon in it is still a name, not a link of another kind.
      assert.ok(sent.endsWith("/") ? !row.href.includes("/") || row.href.endsWith("/") : row.href.startsWith("./"), `${raw} -> ${row.href}`);
    }
  }
  const page = await ask("/admin/");
  assert.equal(page.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  // The URL parser already encodes < > and ", so the listing is also handed raw text itself.
  for (const raw of ['/admin/<img src=x onerror=alert(1)>"\'&/', '/admin/"><script>alert(1)</script>', "/admin/</pre></body><iframe src=//evil.test>/"]) {
    const html = listing(raw, { next: "config" });
    assert.ok(clean(html), raw);
    assert.ok(!/<(script|img|iframe)/i.test(html), raw);
  }
  assert.ok(listing(`/admin/<b>"'&/`).includes("Index of /admin/&lt;b&gt;&quot;&#39;&amp;/"));
});

test("a path that is too long or too deep is not bait", async () => {
  // Long names, each one that somebody could have given a folder.
  const long = (length, tail = "/.env") => {
    let path = "/admin/";
    while (path.length < length - tail.length) path += `${"app-old-".repeat(5).slice(0, length - tail.length - path.length)}/`.slice(0, length - tail.length - path.length);
    return path + tail;
  };
  assert.deepEqual([long(512).length, long(513, "/x.sql").length], [512, 513]);
  for (const tail of ["/.env", "/backup.sql"]) {
    assert.ok(await ask(long(512, tail)), `512 characters ending in "${tail}"`);
    assert.equal(await ask(long(513, tail)), null, `513 characters ending in "${tail}"`);
    assert.deepEqual([isBait(long(512, tail)), isBait(long(513, tail))], [true, false]);
  }
  // Whatever makes it bait: a pattern of the owner's, a list, or a scanner that names itself.
  assert.equal(await ask(long(513), { isBait: () => true }), null);
  assert.equal(await ask(long(513), { patterns: [/a/] }), null);
  assert.equal(await ask(long(513), { headers: { "x-openhack-engagement": "e1" } }), null);
  assert.equal(await ask(long(513), { method: "HEAD" }), null);

  // Deeper than the maze goes, plus four.
  const deep = (segments, leaf = "") => `/admin/${"lib/".repeat(segments - 1 - (leaf ? 1 : 0))}${leaf}`;
  assert.ok(await ask(deep(16)));
  assert.equal(await ask(deep(17)), null);
  assert.ok(await ask(deep(16, "backup.sql")));
  assert.equal(await ask(deep(17, "backup.sql")), null);
  assert.equal(await ask(deep(17, ".env")), null);
  assert.ok(await ask(deep(7), { maxDepth: 3 }));
  assert.equal(await ask(deep(8), { maxDepth: 3 }), null);
  assert.equal(await ask(deep(17), { headers: { "x-openhack-engagement": "e1" } }), null);

  // At the limits a listing offers nothing it would not answer for.
  const edge = rowsOf(await ask(deep(16)));
  assert.deepEqual([edge.folders.length, edge.files.length], [0, 0]);
  // The longest open folders are those of a scanner that names itself, as it
  // finds one anywhere.
  const marked = { headers: { "x-openhack-engagement": "e1" } };
  const brim = await ask(long(505, "/"), marked);
  for (const row of rowsOf(brim).files) assert.ok(await ask(row.path, marked), row.path);
  assert.ok(rowsOf(brim).files.length < 5 && rowsOf(await ask(long(480, "/"), marked)).files.length === 5);

  // A listing is the one decoy that grows with what was asked for, since it
  // shows its own path. The limit on the path is what keeps it small: under a
  // thousand bytes as a rule, and about four thousand at the very worst.
  const size = async (path) => (await ask(path, marked)).bytes.length;
  assert.ok((await size("/admin/config/backup/")) < 1280);
  let largest = 0;
  for (let length = 440; length <= 504; length++) for (const tail of ["", "/"]) largest = Math.max(largest, await size(long(length, tail)));
  assert.ok(largest > 1024 && largest < 4096, `${largest} bytes`);
});

test("archives open, hold one small file, and are never smaller than it", async () => {
  // CRC-32 as zip and gzip define it, worked out here the slow way.
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  for (const path of ["/backup.sql.gz", "/dump.sql.gz", "/db.gz", "/admin/export.sql.gz"]) {
    const gz = await ask(path);
    assert.deepEqual([gz.kind, gz.type, gz.headers.get("content-encoding")], ["gz", "application/gzip", null], path);
    const inner = zlib.gunzipSync(gz.bytes);
    // backup.sql.gz holds exactly what backup.sql next to it is.
    const beside = await ask(path.slice(0, -3) + (path.endsWith(".sql.gz") ? "" : ".sql"));
    if (path.endsWith(".sql.gz")) assert.deepEqual(new Uint8Array(inner), beside.bytes, path);
    assert.ok(inner.toString().startsWith("-- MySQL dump") && inner.toString().includes("CREATE TABLE `users`"), path);
    // Stored, not compressed: the header, one block of five bytes, the data, the trailer.
    assert.equal(gz.bytes.length, inner.length + 23, path);
    assert.deepEqual([...gz.bytes.slice(0, 4), gz.bytes[9], gz.bytes[10]], [0x1f, 0x8b, 8, 0, 3, 1], path);
    assert.ok(gz.bytes.length < 4096, path);
    const view = new DataView(gz.bytes.buffer, gz.bytes.byteOffset);
    assert.equal(view.getUint32(gz.bytes.length - 8, true), crc32(inner));
    assert.equal(view.getUint32(gz.bytes.length - 4, true), inner.length);
  }

  for (const path of ["/backup.zip", "/site.zip", "/admin/export.zip", "/backup.zip.bak"]) {
    const z = await ask(path);
    assert.deepEqual([z.kind, z.type], ["zip", "application/zip"], path);
    assert.ok(z.bytes.length < 4096, path);
    const view = new DataView(z.bytes.buffer, z.bytes.byteOffset);
    // The record at the end says where the directory is and how many files it lists.
    const end = z.bytes.length - 22;
    assert.equal(view.getUint32(end, true), 0x06054b50, path);
    assert.deepEqual([view.getUint16(end + 8, true), view.getUint16(end + 10, true), view.getUint16(end + 20, true)], [1, 1, 0]);
    const size = view.getUint32(end + 12, true);
    const at = view.getUint32(end + 16, true);
    assert.equal(at + size, end, "the directory runs up to the end record");
    // The directory's one entry.
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const entry = { method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), name: view.getUint16(at + 28, true), local: view.getUint32(at + 42, true) };
    assert.equal(size, 46 + entry.name);
    assert.equal(new TextDecoder().decode(z.bytes.slice(at + 46, at + 46 + entry.name)), "README.txt");
    assert.deepEqual([entry.method, entry.packed, entry.local], [0, entry.size, 0], "stored, and the first thing in the file");
    // The file itself, behind its own header, which says the same.
    assert.equal(view.getUint32(0, true), 0x04034b50);
    assert.deepEqual([view.getUint16(8, true), view.getUint32(14, true), view.getUint32(18, true), view.getUint32(22, true), view.getUint16(26, true), view.getUint16(28, true)], [0, entry.crc, entry.size, entry.size, entry.name, 0]);
    const data = z.bytes.slice(30 + entry.name, 30 + entry.name + entry.size);
    assert.equal(30 + entry.name + entry.size, at, "nothing between the file and the directory");
    assert.equal(crc32(data), entry.crc);
    const text = new TextDecoder().decode(data);
    assert.ok(text.startsWith("README\n\n") && /\bwere\b/.test(text), path);
    assert.ok(z.bytes.length > data.length);
    // The time in the archive is the one the note gives.
    const date = view.getUint16(12, true);
    const day = `${1980 + (date >> 9)}-${String((date >> 5) & 15).padStart(2, "0")}-${String(date & 31).padStart(2, "0")}`;
    assert.ok(text.includes(day), `${path}: ${day}`);
  }
  // A tar holds one note too, packed or not.
  for (const path of ["/backup.tar", "/backup.tar.gz", "/backup.tgz"]) {
    const got = await ask(path);
    assert.equal(got.kind, "tar", path);
    const bytes = Buffer.from(path.endsWith(".tar") ? got.bytes : zlib.gunzipSync(got.bytes));
    assert.equal(bytes.length % 512, 0);
    assert.equal(bytes.toString("latin1", 0, 10), "README.txt");
    assert.equal(bytes.toString("latin1", 257, 265), "ustar\x0000");
    const sum = bytes.subarray(0, 512).reduce((all, byte, i) => all + (i >= 148 && i < 156 ? 32 : byte), 0);
    assert.equal(parseInt(bytes.toString("latin1", 148, 154), 8), sum, "its header adds up");
    const size = parseInt(bytes.toString("latin1", 124, 135), 8);
    const text = bytes.toString("latin1", 512, 512 + size);
    assert.ok(text.startsWith("README\n\n") && /\bwere\b/.test(text), path);
    assert.ok(text.includes(new Date(parseInt(bytes.toString("latin1", 136, 147), 8) * 1000).toISOString().slice(0, 10)), "from the day it speaks of");
    assert.ok(bytes.subarray(512 + size).every((byte) => byte === 0));
  }
  // The other two hold the same kind of note, stored as it is, and say how long it is.
  for (const [path, mark] of [["/backup.rar", "526172211a0700"], ["/backup.7z", "377abcaf271c0004"]]) {
    const got = await ask(path);
    assert.equal(got.kind, "tar", path);
    const bytes = Buffer.from(got.bytes);
    assert.equal(bytes.toString("hex", 0, mark.length / 2), mark);
    const [size, sum, from] = path.endsWith("rar") ? [bytes.readUInt32LE(27), bytes.readUInt32LE(36), 62] : [bytes.readUInt32LE(12), null, 32];
    const data = bytes.subarray(from, from + size);
    assert.ok(data.toString("latin1").startsWith("README\n\n"), path);
    if (sum !== null) assert.equal(crc32(data), sum);
    else assert.equal(crc32(bytes.subarray(32 + size)), bytes.readUInt32LE(28));
  }
});

// ---- the rules every body keeps ------------------------------------------

// The rules themselves are in lint.mjs, which the tests of the lures use too.

test("no decoy holds anything that could be used, run or followed", async () => {
  const paths = new Set();
  const add = (...list) => list.forEach((p) => paths.add(p));
  // Every branch of every generator, by name.
  for (const hint of ["", ".production", ".prod", ".live", ".development", ".dev", ".develop", ".local", ".docker", ".staging", ".stage", ".stag", ".uat", ".qa", ".preview", ".test", ".testing", ".ci", ".example", ".sample", ".dist", ".backup", ".bak", ".old", ".save", ".orig", ".swp", ".whatever"]) add(`/.env${hint}`, `/api/.env${hint}`);
  add("/admin/prod.env", "/admin/staging.env", "/admin/dev.env", "/admin/test.env", "/admin/.env.production.local");
  add("/config.json", "/settings.json", "/database.json", "/db.json", "/credentials.json", "/secrets.json", "/secret.json", "/passwords.json", "/.docker/config.json", "/.vscode/sftp.json", "/admin/data.json", "/config.json.bak");
  add("/backup.sql", "/dump.sql", "/db.sql", "/database.sql", "/site.sql", "/www.sql", "/web.sql", "/public_html.sql", "/backups.sql", "/x.sql", "/data.dump", "/backup.sql.bak", "/admin/export.sql.old");
  add("/config.yml", "/config.yaml", "/settings.yml", "/database.yml", "/db.yaml", "/secrets.yml", "/credentials.yaml", "/admin/docker-compose.yml", "/config.yml.bak");
  add("/config.php", "/configuration.php", "/settings.php", "/database.php", "/db.php", "/wp-config.php", "/wp-config.php.bak", "/wp-config.php.old", "/wp-config.php.save", "/wp-config.php.txt", "/admin/index.php", "/admin/login.php", "/phpmyadmin/index.php", "/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php", "/config.php.bak", "/admin/.config.php.swp", "/wp-content/plugins/x/x.php", "/admin/config.php.txt");
  add("/wp-login.php", "/wp-admin", "/wp-admin/", "/wp-admin/admin-ajax.php", "/wp-admin/install.php", "/wp-admin/setup-config.php", "/wp-admin/css/install.css", "/wp-admin/.env", "/blog/wp-login.php", "/wp-login.php/", "/xmlrpc.php", "/blog/xmlrpc.php", "/xmlrpc.php/");
  for (const name of ["README", "README.txt", "README.md", "readme.txt", "HANDOVER", "HANDOVER.md", "handover.txt", "handoff.md", "notes", "notes.md", "NOTES.txt", "note.txt", "todo", "TODO.md", "todo.txt", "CHANGELOG", "CHANGELOG.md", "changes.txt", "HISTORY.md", "x.txt", "about.md", "LICENSE.txt", "index.rst", "doc.markdown", "passwords.txt", "secrets.md", "credentials.txt", "README.txt.bak"]) add(`/admin/${name}`, `/vendor/lib/${name}`);
  add("/passwords.txt", "/password.txt", "/secrets.txt", "/secret.md", "/credentials.txt");
  for (const name of ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "id_rsa.pub", "id_dsa.pub", "id_ecdsa.pub", "id_ed25519.pub"]) add(`/${name}`, `/.ssh/${name}`, `/${name}.bak`);
  add("/.ssh/authorized_keys", "/.ssh/known_hosts", "/.htpasswd", "/.htaccess", "/.netrc", "/.pgpass", "/.npmrc", "/admin/.htpasswd", "/.htpasswd.old");
  for (const ext of ["pem", "key", "crt", "cer", "ppk", "p12", "pfx", "jks", "keystore"]) add(`/admin/server.${ext}`, `/.ssh/deploy.${ext}`);
  add("/backup.zip", "/backups.zip", "/site.zip", "/www.zip", "/admin/export.zip", "/backup.sql.gz", "/dump.sql.gz", "/backup.gz", "/db.gz", "/admin/x.sql.gz");
  add("/backup.tar", "/backup.tar.gz", "/backup.tgz", "/backup.rar", "/backup.7z", "/backup.bak", "/invoices.bak", "/x.old", "/x.orig", "/x.save", "/x.swp");
  add("/.aws/credentials", "/.aws/config", "/credentials", "/secrets.xml", "/config.ini", "/admin/server.conf", "/my.cnf", "/setup.cfg", "/terraform.tfstate", "/terraform.tfstate.backup", "/.kube/config", "/config.xml", "/admin/style.css", "/admin/logo.png", "/.docker/config", "/.svn/wc.db", "/admin/error.log", "/admin/index.html", "/.artex_id");
  for (const name of ["HEAD", "config", "description", "COMMIT_EDITMSG", "ORIG_HEAD", "FETCH_HEAD", "packed-refs", "refs/heads/main", "refs/remotes/origin/main", "refs/remotes/origin/HEAD", "logs/HEAD", "logs/refs/heads/main", "info/refs", "info/exclude", "objects/info/packs", "", "objects/", "refs/", "refs/heads", "hooks/"]) add(`/.git/${name}`, `/shop/.git/${name}`);
  for (const folder of ["/admin", "/admin/", "/administrator/", "/phpmyadmin/", "/pma/", "/adminer/", "/dbadmin/", "/mysql/", "/vendor/", "/.aws/", "/.ssh", "/.docker/", "/.svn/", "/.hg/", "/.vscode/", "/.idea/", "/wp-content/", "/wp-content/uploads/", "/wp-includes/", "/secrets", "/secret/", "/password", "/passwords/", "/admin/.well-known/security/"]) add(folder);
  let maze = "/admin/";
  for (const name of ["config", "backup", "storage", "private", "secrets", "db", "old", "data", "admin", "logs", "tmp", "app", "config", "backup", "storage"]) add((maze += `${name}/`));

  // And a few thousand made up from the same parts, so the numbers that vary get a good airing.
  let seed = 20261225;
  const pick = (list) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return list[seed % list.length];
  };
  const roots = ["", "/admin", "/vendor", "/wp-content/uploads", "/.aws", "/.ssh", "/phpmyadmin", "/api", "/app/v2", "/old", "/backup", "/site", "/admin/config/backup", "/.git", "/x/.git/refs"];
  const names = [...paths].map((p) => p.slice(p.lastIndexOf("/") + 1)).filter(Boolean);
  for (let i = 0; i < 3000; i++) add(`${pick(roots)}/${pick(names)}${pick(["", "", "", ".bak", ".old", "/"])}`);

  for (const path of AI_PATHS) add(path);

  const kinds = new Set();
  let checked = 0;
  for (const path of paths) {
    for (const ip of path.endsWith("/") || checked % 7 === 0 ? [CLIENT, "198.51.100.23", "2001:db8:12::9"] : [CLIENT]) {
      const decoy = await ask(path, { ip });
      if (!decoy) continue;
      kinds.add(decoy.kind);
      const sent = new URL(SITE + path).pathname;
      decoy.base = sent.endsWith("/") ? sent : `${sent}/`;
      assert.deepEqual(faults(decoy), [], `${path} (${decoy.kind})`);
      // What is inside an archive is held to the same rules as what is outside.
      if (decoy.kind === "gz") assert.deepEqual(faults({ ...decoy, kind: "sql", bytes: new Uint8Array(zlib.gunzipSync(decoy.bytes)) }), [], `inside ${path}`);
      if (decoy.kind === "zip") {
        const inner = decoy.bytes.slice(40, 40 + new DataView(decoy.bytes.buffer, decoy.bytes.byteOffset).getUint32(18, true));
        assert.ok(inner.length > 100 && inner[0] !== 0x50 && inner[0] !== 0x1f, "not another archive");
        assert.deepEqual(faults({ ...decoy, kind: "note", bytes: inner }), [], `inside ${path}`);
      }
      if (decoy.kind === "index") assert.ok(decoy.bytes.length < 4096 && !decoy.text.includes(ip), path);
      checked++;
    }
  }
  assert.deepEqual([...kinds].sort(), ["api", "env", "exploit", "git", "gz", "html", "index", "json", "key", "note", "php", "settings", "sql", "stream", "tar", "toml", "yml", "zip"]);
  assert.ok(checked > 2500, `${checked} bodies checked`);

  // The check itself has teeth: each of these is caught.
  const bad = (text, kind = "env", type = "text/plain; charset=utf-8") => {
    const headers = new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow" });
    if (/html/.test(type)) headers.set("content-security-policy", "default-src 'none'; sandbox");
    return faults({ kind, type, status: 200, headers, bytes: new TextEncoder().encode(text), base: "/x/" }).length > 0;
  };
  // The ones shaped like keys are put together here, so that nothing in this
  // file looks like a key to whatever scans repositories for them.
  for (const text of [
    "APP_URL=https://example.co\n",
    "MAIL_HOST=smtp.mailhost.org\n",
    "DB_HOST=10.0.0.5\n",
    "DB_HOST=localhost\n",
    "admin@mail.example.io\n",
    `-----${"BEGIN"} OPENSSH PRIVATE KEY-----\n`,
    "#!/bin/sh\n",
    `AWS_ACCESS_KEY_ID=${"AKIA"}${"Q".repeat(16)}\n`,
    `STRIPE_SECRET=${["sk", "live", "q".repeat(24)].join("_")}\n`,
    `TOKEN=${"ghp"}_${"q".repeat(36)}\n`,
    `admin:${"$apr1"}$qqqqqqqq${"q".repeat(22)}\n`,
    `PASSWORD=${"0123456789abcdef".repeat(2)}\n`,
    "url = https://git.example.com/acme/app.git\n",
    "image: redis\n",
    "url = git@git.example.com:app.git\n",
    "see https://code.example.dev/\n",
  ]) assert.ok(bad(text), text);
  assert.ok(bad("<html><body><form><input name=pwd></form></body></html>", "html", "text/html; charset=utf-8"));
  assert.ok(bad('<html><body><a href="x" onclick="y">z</a></body></html>', "index", "text/html; charset=utf-8"));
  assert.ok(bad("<?php\nsystem($_GET['c']);\n", "php"));
  assert.ok(bad("-- x\nDROP TABLE `users`;\n", "sql"));
  for (const text of ["Please run the script.\n", "You should check the logs.\n", "A newer model of the server was installed.\n", "It was copied from the old system.\n", "See /etc/passwd for more.\n", "The list was moved to vault.example.com and kept there.\n", "It was kept on 192.0.2.7 for a week.\n", "Caf\u00e9 notes were kept.\n", `${"a".repeat(161)}\n`]) assert.ok(bad(text, "note"), text);
  assert.ok(!bad("The files were moved on 2026-11-18 and logged as change 12345.\n", "note"));
});

test("settings get settings and logins get logins, by name", async () => {
  const { fileDecoy } = await import("../src/decoys.js");
  turnWorld(Date.now());
  for (const path of ["/config.prod.json", "/runtime-config.json", "/wp-content/uploads/x/settings_backup.json", "/config/env.json", "/credentials/config.json", "/appsettings.production.json", "/.vscode/sftp.json"]) assert.equal(fileDecoy(path).kind, "settings", path);
  for (const path of ["/credentials/credentials.json", "/service-account.json", "/users.json", "/.composer/auth.json", "/.docker/config.json", "/token_settings.json", "/package.json"]) assert.equal(fileDecoy(path).kind, "json", path);
  assert.match(JSON.parse(fileDecoy("/appsettings.json").body).ConnectionStrings.Default, /Pwd=changeme$/);
});

test("a file has the form its name promises", async () => {
  const { fileDecoy } = await import("../src/decoys.js");
  turnWorld(Date.now());
  for (const path of ["/config.ini", "/admin/server.conf", "/my.cnf.bak", "/setup.cfg"]) {
    const lines = fileDecoy(path).body.split("\n").filter(Boolean);
    assert.ok(lines[0].startsWith("; ") && lines.includes("[database]"), path);
    for (const line of lines.slice(1)) assert.match(line, /^(?:\[[a-z]+\]|[a-z_]+ = \S+)$/, `${path}: ${line}`);
  }
  for (const path of ["/terraform.tfstate", "/infra/terraform.tfstate.backup"]) {
    const state = JSON.parse(fileDecoy(path).body);
    assert.equal(state.version, 4);
    assert.match(state.lineage, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.ok(state.resources.length > 3 && state.resources.every((one) => one.instances[0].attributes.hostname));
  }
  assert.match(fileDecoy("/.kube/config").body, /^# .*\napiVersion: v1\nkind: Config\n/);
  assert.equal(fileDecoy("/.svn/entries").body, "12\n");
  assert.match(fileDecoy("/.hg/hgrc").body, /^\[paths\]\ndefault = https:/);
  for (const path of ["/backup.rar", "/site.7z", "/x/old.tgz"]) assert.equal(fileDecoy(path).kind, "tar", path);
  assert.match(fileDecoy("/.git-credentials").body, /^# The saved logins were removed on /);
});

test("a cloud's key file has the layout of one", async () => {
  const text = async (path) => (await labyrinth(new Request(`https://site.test${path}`), { delayMs: 5 })).text();
  assert.match(await text("/.aws/credentials"), /^# .+\n\[default\]\naws_access_key_id = \S+\naws_secret_access_key = \S+\n$/);
  assert.match(await text("/.aws/config"), /^# .+\n\[default\]\nregion = us-east-1\noutput = json\n$/);
});
