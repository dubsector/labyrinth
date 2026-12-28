// The tests that need text like that of an attack are in test/samples/, a folder of their
// own. A virus scanner may take such text for the real thing, so a computer at home can
// leave the folder out:
//   git sparse-checkout set --no-cone '/*' '!/test/samples/'
// The tests are then named here as left out. On GitHub none may be missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
let files = [];
try {
  files = execFileSync("git", ["ls-files", "test/samples"], { cwd: root, encoding: "utf8" }).split("\n").filter((file) => file.endsWith(".mjs"));
} catch {
  // Not a working copy of git: an archive has the folder or it does not.
}
const missing = files.filter((file) => !existsSync(new URL(file, root)));

if (process.env.CI) test("no test with samples is missing", () => assert.deepEqual(missing, []));
for (const file of files) {
  if (missing.includes(file)) test(file, { skip: "left out on this computer, GitHub runs it" }, () => {});
  else if (file.endsWith(".test.mjs")) await import(new URL(file, root));
}
