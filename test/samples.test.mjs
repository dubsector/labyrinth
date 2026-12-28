// The tests that need text like that of an attack are in test/samples/, a folder of their
// own. A virus scanner may take such text for the real thing, so a computer at home can
// leave the folder out:
//   git sparse-checkout set --no-cone '/*' '!/test/samples/'
// The tests are then named here as left out. On GitHub none may be missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";

const root = new URL("../", import.meta.url);
let files = [];
try {
  files = execFileSync("git", ["ls-files", "test/samples"], { cwd: root, encoding: "utf8" }).split("\n").filter((file) => file.endsWith(".mjs"));
} catch {
  // Not a working copy of git: an archive has the folder or it does not.
}
const missing = files.filter((file) => !existsSync(new URL(file, root)));

if (process.env.CI) test("no test with samples is missing", () => assert.deepEqual(missing, []));
// Each in a process of its own, as the runner does it, or one would find the clock that
// another one set. Without the mark that tells the runner it is inside of a test already.
const { NODE_TEST_CONTEXT, ...env } = process.env;
const run = (file) => promisify(execFile)(process.execPath, ["--test", "--test-reporter=spec", file], { cwd: root, env, maxBuffer: 1 << 26 });
test("the tests with samples", { concurrency: availableParallelism() }, async (t) => {
  await Promise.all(
    files.map((file) => {
      if (missing.includes(file)) return t.test(file, { skip: "left out on this computer, GitHub runs it" }, () => {});
      if (!file.endsWith(".test.mjs")) return undefined;
      return t.test(file, async () => {
        const { stdout } = await run(file).catch((err) => assert.fail(err.stdout || String(err)));
        assert.match(stdout, /pass [1-9]/, "there are tests in it");
      });
    })
  );
});
