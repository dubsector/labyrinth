// The one command that makes a dashboard, with Cloudflare and npm played by the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup, Stop } from "../tools/install.mjs";

const HOST = "labyrinth-dashboard.you.workers.dev";
async function play({ answers = {}, there = [], signedIn = true, taken = false, fail = "", prepare = () => {}, accounts = [{ id: "a1", name: "Mine" }] } = {}, look) {
  const cwd = mkdtempSync(join(tmpdir(), "labyrinth-test-"));
  const w = { cwd, calls: [], said: [], asked: [], secrets: {}, folder: join(cwd, "labyrinth-dashboard"), in: signedIn };
  w.file = (name) => readFileSync(join(w.folder, name), "utf8");
  const run = (folder, command, args, options = {}) => {
    const line = [command, ...args].join(" ");
    w.calls.push({ line, folder, env: options.env });
    if (fail && line.startsWith(fail)) return { ok: false, out: "" };
    if (args[0] === "whoami") return { ok: true, out: JSON.stringify({ loggedIn: w.in, accounts: w.in ? accounts : [] }) };
    if (args[0] === "login") w.in = true;
    if (args[0] === "deployments") return { ok: taken, out: "" };
    if (args[0] === "deploy") writeFileSync(options.env.WRANGLER_OUTPUT_FILE_PATH, `${JSON.stringify({ type: "wrangler-session" })}\n${JSON.stringify({ type: "deploy", targets: [`https://${HOST}`, "schedule: 17 * * * *"] })}\n`);
    if (line.startsWith("wrangler secret list")) return { ok: true, out: JSON.stringify(there.map((name) => ({ name }))) };
    if (line.startsWith("wrangler secret bulk")) Object.assign(w.secrets, JSON.parse(options.input));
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
    assert.equal(w.calls.filter((c) => c.line === "wrangler deploy").length, 2, "again, once it knows its address");
    assert.match(w.secrets.LABYRINTH_COOKIE_SECRET, /^[0-9a-f]{64}$/);
    assert.deepEqual([w.secrets.LABYRINTH_ALLOWED_EMAILS, w.secrets.CF_ACCOUNT_ID, w.secrets.LABYRINTH_ACCESS_TEAM], ["you@example.com", "a1", "you"]);
    assert.ok(w.calls.some((c) => c.line === "wrangler secret put LABYRINTH_AE_TOKEN"), "Wrangler asks for the key, not this");
    assert.ok(!w.said.join("\n").includes(w.secrets.LABYRINTH_COOKIE_SECRET) && !w.calls.some((c) => c.line.includes(w.secrets.LABYRINTH_COOKIE_SECRET)));
    assert.ok(w.calls.filter((c) => c.line === "wrangler deploy").every((c) => c.env.CLOUDFLARE_ACCOUNT_ID === "a1"));
  }));

test("run again it moves to the release it came with, and replaces no secret", () =>
  play({ answers: email(), there: ["LABYRINTH_COOKIE_SECRET", "CF_ACCOUNT_ID", "LABYRINTH_ALLOWED_EMAILS", "LABYRINTH_AE_TOKEN", "OIDC_CLIENT_ID"] }, async (w) => {
    await w.go();
    const now = w.file("package.json");
    writeFileSync(join(w.folder, "package.json"), now.replace(/dashboard-v[\d.]+(?=\.tar)/, "dashboard-v0.1.0"));
    w.asked.length = 0;
    await w.go();
    assert.equal(w.file("package.json"), now);
    assert.deepEqual([w.secrets, w.asked], [{}, []]);
  }));

test("it never writes over something of yours", async () => {
  await play({ taken: true, answers: { "Type yes": "no" } }, async (w) => {
    await assert.rejects(w.go, Stop);
    assert.ok(!w.calls.some((c) => c.line === "wrangler deploy") && !existsSync(w.folder));
  });
  // Also when the first try stopped halfway.
  await play({ fail: "npm", taken: true }, async (w) => {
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
