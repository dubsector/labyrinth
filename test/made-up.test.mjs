// Names that nobody has, which scanners ask for to see whether a site says yes
// to everything. Each of them has to get the site's own 404, and the names that
// scanners really look for must go on being answered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { labyrinth, isBait, baitAs } from "../src/trap.js";
import { madeUp, madeUpPath, testsTheTrap } from "../src/made-up.js";
import { exploitOf } from "../src/exploits.js";
import { judgeBait } from "../src/decide.js";
import { baitSuggestions, waiting } from "../src/suggest.js";
import { emptyRules } from "../src/rules.js";
import { createLures } from "../src/lures.js";
import { labyrinthFetch, labyrinthMiss, forget } from "../src/index.js";

const HOSTS = ["shop.example", "www.some-site.test"];
async function answers(path, host, method, options = {}) {
  const res = labyrinth(new Request(`https://${host}${path}`, { method, headers: { "cf-connecting-ip": "203.0.113.9", ...options.headers } }), { delayMs: 1, ...options });
  if (res && res.body) await res.body.cancel();
  return res !== null;
}
// GET and HEAD, twice, on two hosts, as it is and in capitals.
async function always(path, want, options) {
  const hosts = path.includes("{host}") ? HOSTS.slice(0, 1) : HOSTS;
  for (const host of hosts)
    for (const written of [path.replace("{host}", "shop"), path.replace("{host}", "shop").toUpperCase()])
      for (const method of ["GET", "HEAD", "GET", "HEAD"]) assert.equal(await answers(written, host, method, options), want, `${method} ${host}${written}`);
}

const FOLDERS = ["", "/.git", "/.git/objects", "/.git/refs/heads", "/.git/logs", "/.svn", "/.hg", "/.bzr", "/.ssh", "/.aws", "/.vscode", "/.idea", "/.kube", "/.docker", "/.github", "/.claude", "/.cursor", "/.well-known", "/api", "/admin", "/wp-admin", "/wp-content", "/wp-content/plugins", "/wp-includes", "/vendor", "/backup", "/backups", "/config", "/actuator", "/telescope", "/debug", "/old", "/logs", "/s", "/cgi-bin", "/phpmyadmin", "/v2", "/uploads", "/assets", "/linux"];
const ENDINGS = ["", "/", ".env", ".json", ".sql", ".zip", ".bak", ".php", ".txt", ".js", ".js.map", ".yml", ".xml", ".pem", ".key", ".log", ".conf", ".html"];

// Random names that are the same in every run.
let state = 2463534242;
const roll = (n) => ((state ^= state << 13), (state ^= state >>> 17), (state ^= state << 5), (state >>> 0) % n);
const draw = (letters, length) => Array.from({ length }, () => letters[roll(letters.length)]).join("");
const LETTERS = "abcdefghijklmnopqrstuvwxyz";

test("the names that scanners tested with get the site's own 404", async () => {
  for (const path of ["/.hg/reconx-3fa94c0be1d2", "/.svn/reconx-7be01c94d2fa", "/.vscode/zzcanary-4b170a0362e0aec8.json", "/zzcanary-29ee853767246bdc.sql", "/.ssh/zzcanary-6e2ca8010bd47a54"]) await always(path, false);
});

test("a random name gets nothing in any folder, with any ending", async () => {
  for (const name of ["3fa94c0be1d2", "k3jx9qzt", "fjwqkzptxvbnmhgrlsdqwpozxkjvbnct", draw(LETTERS, 96), "0b7e4c1a-93d2-4f60-8a1e-5c2d7b9f0e34"])
    for (const folder of FOLDERS) for (const ending of ENDINGS) for (const method of ["GET", "HEAD"]) assert.equal(await answers(`${folder}/${name}${ending}`, HOSTS[0], method), false, `${method} ${folder}/${name}${ending}`);
});

test("hardly any random name passes for a real one", () => {
  // A few letters now and then spell something that could be a word.
  const kinds = [
    [0.002, "0123456789abcdef", [8, 12, 16, 32]],
    [0.01, `${LETTERS}0123456789`, [8, 10, 12, 20]],
    [0.01, LETTERS, [16, 24, 32]],
    [0.04, LETTERS, [8, 10, 12]],
    [0.12, LETTERS, [6]],
  ];
  for (const [most, letters, lengths] of kinds)
    for (const length of lengths) {
      let passed = 0;
      for (let i = 0; i < 2000; i++) {
        const name = draw(letters, length);
        if (FOLDERS.some((folder) => !folder.startsWith("/.git") && ENDINGS.some((ending) => isBait(`${folder}/${name}${ending}`)))) passed++;
      }
      assert.ok(passed <= most * 2000, `${passed} of 2000 names of ${length} from ${letters.length} characters`);
    }
});

test("a random folder has nothing in it", async () => {
  for (const path of ["/admin/k3jx9qzt/", "/vendor/k3jx9qzt/k3jx9qzt/", "/wp-content/plugins/k3jx9qzt/readme.txt", "/wp-content/themes/k3jx9qzt/style.css", "/k3jx9qzt/.env", "/k3jx9qzt/.git/config", "/k3jx9qzt/.git/HEAD", "/k3jx9qzt/wp-login.php", "/k3jx9qzt/admin/", "/k3jx9qzt/vendor/phpunit/phpunit/src/util/php/eval-stdin.php"]) await always(path, false);
  const at = (path) => new URL(path, "https://shop.example");
  const plain = new Request("https://shop.example/");
  assert.equal(exploitOf(plain, at("/lib/vendor/phpunit/src/eval-stdin.php")), "PHPUnit");
  assert.equal(exploitOf(plain, at("/k3jx9qzt/eval-stdin.php")), "");
  // What an attack makes up behind the address it is aimed at is its own.
  assert.equal(exploitOf(plain, at("/actuator/gateway/routes/k3jx9qzt")), "Spring Gateway");
});

test("nothing can be added to a real name", async () => {
  for (const path of ["/.env.k3jx9qzt", "/.env.qzxv", "/.envk3jx", "/backup-k3jx9qzt.zip", "/config.php.k3jx9qzt", "/wp-config.php.k3jx", "/.k3jx9qzt", "/.k3jx9qzt.swp", "/credentials.qzxv", "/secrets.k3jx"]) await always(path, false);
});

test("words that say it is a test, and folders nobody knows", async () => {
  for (const path of ["/admin/does-not-exist.php", "/nonexistent.bak", "/admin/canary/", "/admin/this-is-not-found.php", "/admin/purple-table/", "/wp-content/plugins/purple-table/", "/admin/purple-table/config/", "/admin/purple-table.txt"]) await always(path, false);
  // Odd spellings. No real name is written this way.
  for (const path of ["/%61dmin/k3jx9qzt/", "/admin/%63onfig.php", "/.%65nv", "/admin/config.php.", "/.env.", "//admin//k3jx9qzt", "/admin//k3jx9qzt.php", "/admin/a%20b.sql"]) await always(path, false);
});

test("what scanners look for is still there", async () => {
  const plugins = ["my-calendar", "ai-engine", "all-in-one-seo-pack", "translatepress-multilingual", "modula-best-grid-gallery", "js_composer", "w3-total-cache", "contact-form-7", "woocommerce", "elementor", "wp-file-manager", "revslider", "duplicator", "ultimate-member"].map((name) => `/wp-content/plugins/${name}/readme.txt`);
  const inFolders = ["/.svn/wc.db", "/core/.svn/wc.db", "/.svn/entries", "/.vscode/sftp.json", "/.vscode/settings.json", "/.aws/credentials", "/.docker/config.json", "/.hg/store/fncache", "/.hg/dirstate", "/admin/phpinfo.php", "/wp-admin/setup-config.php", "/wp-admin/css/colors/blue/", "/wp-content/uploads/greenshift/settings_backup.json", "/wp-content/debug.log", "/wp-includes/wlwmanifest.xml", "/wp-content/themes/twentytwentyfour/style.css", "/.idea/workspace.xml", "/vendor/composer/installed.json", "/phpmyadmin/index.php", "/.ssh/id_ed25519", "/.ssh/id_rsa.old"];
  const copies = ["/wp-config.bak", "/.env.bak", "/.env.save", "/config.inc.php.bak", "/web.config.old", "/db_backup.sql", "/mysqldump.sql", "/backup.sql.gz", "/s3/.env.bak", "/backup/{host}.sql", "/backup2024.sql", "/backup-2026-12-18.sql", "/db-20261218.sql", "/index.php~.bak", "/users.sql", "/.config.php.swp"];
  const elsewhere = ["/api/.env", "/app/.env.production", "/laravel/.env", "/old/wp-login.php", "/xmlrpc.php", "/.htpasswd", "/sftp-config.json.bak", "/phpmyadmin/", "/secrets.txt2024", "/site.rar"];
  for (const path of [...plugins, ...inFolders, ...copies, ...elsewhere]) await always(path, true);
  for (const name of ["phpmyadmin", "wlwmanifest.xml", "xmlrpc.php", "sftp-config.json", "id_ed25519", ".htpasswd", ".DS_Store", "utf8mb4", "app-20261218.log", "v2.1.4", "php7", "twentytwentyfive", "jquery-3.7.1.min.js"]) assert.equal(madeUp(name), false, name);
});

test("an answer to a name that is on no list says so", async () => {
  const seen = {};
  for (const path of ["/admin/purple-table.php", "/purple.sql", "/wp-content/plugins/purple-table/readme.txt", "/admin/config.php", "/.env", "/backup.sql", "/wp-content/plugins/"]) {
    await answers(path, HOSTS[0], "GET", { onHit: (hit) => (seen[path] = hit.unknown) });
  }
  assert.deepEqual(Object.values(seen), [true, true, true, false, false, false, false]);
});

test("a site's own name is no random name, whatever it looks like", () => {
  assert.equal(isBait("/backup/xkcdfgh.sql", undefined, "www.xkcdfgh.example"), true);
  assert.equal(isBait("/backup/xkcdfgh.example.sql", undefined, "xkcdfgh.example"), true);
  assert.equal(isBait("/backup/xkcdfgh.sql", undefined, "shop.example"), false);
});

test("what was learned is an exact path, and answers whatever it looks like", async () => {
  const learned = "/s/9f3e27a1c4/_/pom.properties";
  await always(learned, true, { isBait: (path) => path.toLowerCase() === learned });
  // A scanner that names itself is trapped on any path but a made-up one.
  const marked = { headers: { "x-openhack-engagement": "e1" } };
  await always("/some/page/", true, marked);
  await always("/some/k3jx9qzt/", false, marked);
});

test("a made-up name is never learned, and never suggested", () => {
  const asked = (path) => ({ path, ips: 10, sure: 10, caught: 10, browsers: 0, careful: false });
  assert.equal(judgeBait(asked("/debug/reconx-3fa94c0be1d2.php")).clear, false);
  assert.equal(judgeBait(asked("/debug/reports.php")).clear, true);
  const rows = ["/debug/reconx-3fa94c0be1d2.php", "/debug/reports.php"].map((path) => ({ path, type: "Generic script", n: 20, ips: 10, first: 1, last: 2 }));
  assert.deepEqual(baitSuggestions({ rows }, emptyRules(), null, 0).map((s) => s.path), ["/debug/reports.php"]);
});

test("what the trap answers already is not waiting to be learned", () => {
  const bait = ["/graphql", "/.env", "/debug/reports.php"].map((path) => ({ id: `bait:${path}`, path, ips: 3 }));
  assert.deepEqual(waiting({ v: 1, bait }, emptyRules()).bait.map((s) => s.path), ["/debug/reports.php"]);
});

test("nothing Labyrinth offers leads to a 404", async () => {
  const lures = createLures({ key: "k".repeat(40), mode: "full" });
  for (const wild of [false, true])
    for (let i = 0; i < 6; i++) {
      const ip = `198.51.100.${i}`;
      const queue = ["/admin/", "/vendor/", "/wp-content/", "/.ssh/", "/phpmyadmin/"];
      const seen = new Set(queue);
      while (queue.length) {
        const path = queue.shift();
        const res = labyrinth(new Request(`https://shop.example${path}`, { headers: { "cf-connecting-ip": ip } }), { delayMs: 1, lures, wild });
        assert.ok(res, `${path}${wild ? " in Minotaur mode" : ""}`);
        const type = res.headers.get("content-type");
        if (!type.startsWith("text/html") || /\/intranet\//.test(path)) {
          await res.body.cancel();
          continue;
        }
        for (const [, href] of (await res.text()).matchAll(/href="([^"]+)"/g)) {
          const next = new URL(href, `https://shop.example${path}`).pathname;
          if (next.startsWith(path) && !seen.has(next)) seen.add(next), queue.push(next);
        }
      }
      assert.ok(seen.size > 100, String(seen.size));
    }
});

test("a test of the trap is written down once, as one, and changes nothing", async () => {
  forget();
  const misses = [];
  const hits = [];
  const env = { LABYRINTH_MISS_AE: { writeDataPoint: (p) => misses.push(p) }, LABYRINTH_AE: { writeDataPoint: (p) => hits.push(p) } };
  const ctx = { waitUntil() {} };
  const visit = async (path) => {
    const request = new Request(`https://shop.example${path}`, { headers: { "cf-connecting-ip": "203.0.113.44" } });
    const res = await labyrinthFetch(request, env, ctx);
    if (!res) labyrinthMiss(request, env);
    return res;
  };
  assert.equal(await visit("/.hg/reconx-3fa94c0be1d2"), null, "the site answers, as for any path");
  assert.equal(await visit("/about-our-shop"), null);
  assert.equal(await visit("/assets/app.3f2a9c1b.js"), null);
  assert.deepEqual([misses.map((p) => p.blobs[12]), hits.length], [["tested", "", ""], 0]);
  assert.equal(testsTheTrap("/zzcanary-29ee853767246bdc.sql"), true);
  assert.equal(testsTheTrap("/admin/config.php"), false);
});

test("the check takes next to no time, however long the path", () => {
  const paths = [`/${"a-".repeat(250)}`, `/${"ab1".repeat(170)}`, `/admin/${"abcdefgh/".repeat(55)}`, `/${".bak".repeat(127)}`, `/${"-".repeat(511)}`, `/${"a1".repeat(255)}`];
  for (const path of paths) {
    const start = performance.now();
    for (let i = 0; i < 200; i++) madeUpPath(path, "shop.example"), baitAs(path.slice(0, 512), undefined, "shop.example");
    const each = (performance.now() - start) / 200;
    assert.ok(each < 1, `${each.toFixed(3)} ms for ${path.slice(0, 20)}`);
  }
});
