// The header for a test of your own that is not to be counted:
//
//   LABYRINTH_TEST_KEY=... node tools/test-seal.mjs example.com
//
// The key may also be in the file .env, which git leaves alone.
import { readFileSync, existsSync } from "node:fs";
import { sealFor, TEST_HEADER } from "../src/selftest.js";
const file = new URL("../.env", import.meta.url);
const key = process.env.LABYRINTH_TEST_KEY || (existsSync(file) && /^LABYRINTH_TEST_KEY=(\S+)/m.exec(readFileSync(file, "utf8"))?.[1]) || "";
const host = process.argv[2] || "";
if (key.length < 32 || !host) {
  console.error("Needs LABYRINTH_TEST_KEY, 32 characters or more, and the site's host name.");
  process.exit(1);
}
console.log(`${TEST_HEADER}: ${await sealFor(key, host)}`);
