// The one command that makes a dashboard, with Cloudflare and npm played by the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup, Stop } from "../tools/install.mjs";

const HOST = "labyrinth-dashboard.you.workers.dev";
// there: what is set on the Worker, or null when there is none. broken: what the look for it says instead.
async function play({ answers = {}, there = null, broken = "", signedIn = true, fail = "", prepare = () => {}, accounts = [{ id: "a1", name: "Mine" }] } = {}, look) {
  const cwd = mkdtempSync(join(tmpdir(), "labyrinth-test-"));
  const w = { cwd, calls: [], said: [], asked: [], secrets: {}, folder: join(cwd, "labyrinth-dashboard"), in: signedIn, set: there && new Set(there) };
  w.file = (name) => readFileSync(join(w.folder, name), "utf8");
  const run = (folder, command, args, options = {}) => {
    const line = [command, ...args].join(" ");
    w.calls.push({ line, folder, env: options.env });
    if (fail && `${line} `.startsWith(`${fail} `)) return { ok: false, out: "", err: "" };
    if (args[0] === "whoami") return { ok: true, out: JSON.stringify({ loggedIn: w.in, accounts: w.in ? accounts : [] }) };
    if (args[0] === "login") w.in = true;
    if (args[0] === "deployments") {
      if (broken || !w.set) return { ok: false, out: "", err: broken || "This Worker does not exist on your account. [code: 10007]" };
      return { ok: true, out: JSON.stringify([{ created_on: "2026-12-02T00:00:00Z", versions: [{ version_id: "new" }] }, { created_on: "2026-12-01T00:00:00Z", versions: [{ version_id: "old" }] }]) };
    }
    if (line.startsWith("wrangler versions view")) return { ok: true, out: JSON.stringify({ resources: { bindings: args[2] === "new" ? [...w.set].map((name) => ({ name })) : [] } }) };
    if (args[0] === "deploy") {
      w.set = new Set([...(w.set || []), "LABYRINTH_ROLE", ...(/^\s*"LABYRINTH_DASHBOARD_HOST"/m.test(readFileSync(join(folder, "wrangler.jsonc"), "utf8")) ? ["LABYRINTH_DASHBOARD_HOST"] : [])]);
      writeFileSync(options.env.WRANGLER_OUTPUT_FILE_PATH, `${JSON.stringify({ type: "wrangler-session" })}\n${JSON.stringify({ type: "deploy", targets: [`https://${HOST}`, "schedule: 17 * * * *"] })}\n`);
    }
    if (line.startsWith("wrangler secret bulk")) {
      const sent = JSON.parse(options.input);
      // Cloudflare takes no secret whose name is in use for a plain variable.
      if (Object.keys(sent).some((name) => w.set.has(name))) return { ok: false, out: "", err: "" };
      Object.assign(w.secrets, sent);
      for (const name of Object.keys(sent)) w.set.add(name);
    }
    return { ok: true, out: "" };
  };
  const ask = async (question) => {
    w.asked.push(question);
    const key = Object.keys(answers).find((k) => question.includes(k));
    const answer = key === undefined ? "" : answers[key];
    return Array.isArray(answer) ? answer.shift() : answer;
  };
  try {
    prepare(cwd);
    w.go = () => setup({ ask, say: (line) => w.said.push(line), run, cwd });
    await look(w);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const email = () => ({ "e-mail": ["nonsense", "you@example.com"] });

test("a new dashboard: folder, deploy, its own address, secrets, and what is left to do", () =>
  play({ answers: { ...email(), "team name": "you", "AUD tag": "ab".repeat(32) }, signedIn: false }, async (w) => {
    assert.equal((await w.go()).host, HOST);
    assert.match(w.file("wrangler.jsonc"), new RegExp(`\\n    "LABYRINTH_DASHBOARD_HOST": "${HOST.replaceAll(".", "\\.")}",`));
    assert.ok(existsSync(join(w.folder, ".gitignore")));
    assert.match(w.file(".npmrc"), /^allow-remote=root$/m);
    assert.equal(w.calls.filter((c) => c.line === "wrangler deploy").length, 2, "again, once it knows its address");
    assert.match(w.secrets.LABYRINTH_COOKIE_SECRET, /^[0-9a-f]{64}$/);
    assert.deepEqual([w.secrets.LABYRINTH_ALLOWED_EMAILS, w.secrets.CF_ACCOUNT_ID, w.secrets.LABYRINTH_ACCESS_TEAM], ["you@example.com", "a1", "you"]);
    assert.ok(w.calls.some((c) => c.line === "wrangler secret put LABYRINTH_AE_TOKEN"), "Wrangler asks for the key, not this");
    assert.ok(!w.said.join("\n").includes(w.secrets.LABYRINTH_COOKIE_SECRET) && !w.calls.some((c) => c.line.includes(w.secrets.LABYRINTH_COOKIE_SECRET)));
    assert.ok(w.calls.filter((c) => c.line === "wrangler deploy").every((c) => c.env.CLOUDFLARE_ACCOUNT_ID === "a1"));
  }));

const DONE = ["LABYRINTH_ROLE", "LABYRINTH_COOKIE_SECRET", "CF_ACCOUNT_ID", "LABYRINTH_ALLOWED_EMAILS", "LABYRINTH_AE_TOKEN", "OIDC_CLIENT_ID"];
test("run again it moves to the release it came with, and replaces no secret", () =>
  play({ answers: { ...email(), "Type yes": "yes" }, there: DONE }, async (w) => {
    await w.go();
    const now = w.file("package.json");
    writeFileSync(join(w.folder, "package.json"), now.replace(/dashboard-v[\d.]+(?=\.tar)/, "dashboard-v0.1.0"));
    w.asked.length = 0;
    await w.go();
    assert.equal(w.file("package.json"), now);
    assert.deepEqual([w.secrets, w.asked], [{}, []]);
  }));

test("it never writes over something of yours", async () => {
  await play({ there: ["SOMETHING"], answers: { "Type yes": "no" } }, async (w) => {
    await assert.rejects(w.go, Stop);
    assert.ok(!w.calls.some((c) => c.line === "wrangler deploy") && !existsSync(w.folder));
  });
  // Also when the first try stopped halfway.
  await play({ fail: "npm", there: ["SOMETHING"] }, async (w) => {
    await assert.rejects(w.go, /npm/);
    const asked = w.asked.length;
    w.calls.length = 0;
    await assert.rejects(w.go, /npm/);
    assert.equal(w.asked.length, asked);
    assert.ok(!w.calls.some((c) => c.line === "wrangler deploy"));
  });
  await play({ prepare: (cwd) => mkdirSync(join(cwd, "labyrinth-dashboard")) }, async (w) => {
    await assert.rejects(w.go, /something else/);
    assert.equal(w.calls.length, 0);
  });
});

test("what goes wrong is said, and more than one account is asked about", async () => {
  await play({ fail: "npm" }, (w) => assert.rejects(w.go, /npm could not/));
  await play({ fail: "wrangler deploy" }, (w) => assert.rejects(w.go, /did not take it/));
  await play({ signedIn: true, accounts: [] }, (w) => assert.rejects(w.go, /Not signed in/));
  await play({ accounts: [{ id: "a1", name: "One" }, { id: "a2", name: "Two" }], answers: { ...email(), "Which account": "2", skip: "skip", "team name": "you", "AUD tag": "short" } }, async (w) => {
    await w.go();
    assert.equal(w.secrets.CF_ACCOUNT_ID, "a2");
    assert.ok(!("LABYRINTH_ACCESS_AUD" in w.secrets) && !w.calls.some((c) => c.line.includes("secret put")));
  });
});

// A copy of the folder from the "Deploy" button, for a Worker of another name.
const copied = (cwd) => {
  cpSync(new URL("../labyrinth-dashboard/", import.meta.url), join(cwd, "labyrinth-dashboard"), { recursive: true });
  const path = join(cwd, "labyrinth-dashboard", "wrangler.jsonc");
  writeFileSync(path, readFileSync(path, "utf8").replace('"name": "labyrinth-dashboard"', '"name": "my-traps"'));
};

test("what was set in Cloudflare stays: its own address, and plain variables", () =>
  play({ there: [...DONE, "LABYRINTH_DASHBOARD_HOST"], prepare: copied }, async (w) => {
    const before = w.file("wrangler.jsonc");
    await w.go();
    assert.equal(w.file("wrangler.jsonc"), before, "no other address is written");
    assert.equal(w.calls.filter((c) => c.line === "wrangler deploy").length, 1);
    assert.ok(w.calls.some((c) => c.line === "wrangler deployments list --name my-traps --json"));
    assert.deepEqual([w.secrets, w.asked], [{}, []]);
  }));

test("one that stopped after the first deploy is finished", () =>
  play({ there: ["LABYRINTH_ROLE"], prepare: copied, answers: email() }, async (w) => {
    await w.go();
    assert.ok(w.file("wrangler.jsonc").includes(`\n    "LABYRINTH_DASHBOARD_HOST": "${HOST}",`));
    assert.equal(w.secrets.LABYRINTH_ALLOWED_EMAILS, "you@example.com");
  }));

test("half a login in plain variables is completed, and one that is not saved is said", async () => {
  const login = { "team name": "you", "AUD tag": "ab".repeat(32) };
  const there = [...DONE.filter((name) => name !== "OIDC_CLIENT_ID"), "LABYRINTH_DASHBOARD_HOST"];
  await play({ there: [...there, "LABYRINTH_ACCESS_TEAM"], prepare: copied, answers: login }, async (w) => {
    await w.go();
    assert.deepEqual(Object.keys(w.secrets), ["LABYRINTH_ACCESS_AUD"]);
  });
  await play({ there, prepare: copied, answers: login, fail: "wrangler secret bulk" }, (w) => assert.rejects(w.go, /login could not be saved/));
});

test("no answer about a Worker is not taken as none", () =>
  play({ broken: "Authentication error [code: 10000]", answers: email() }, async (w) => {
    await assert.rejects(w.go, /did not say whether/);
    assert.ok(!w.calls.some((c) => c.line === "wrangler deploy"));
  }));
