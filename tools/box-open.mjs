#!/usr/bin/env node
// Opens the keys of payloads that are locked for their owner alone, for the box to read.
// Run it on a computer of your own:
//
//     node tools/box-open.mjs
//
// It asks for the text that the box shows, and for your own key from the password
// manager, and gives back a text for the box. The key was saved with the fingerprint of
// the box at its end, and a text that asks for another one gets nothing. It never
// sees a payload, only keys, and it asks nobody and writes nothing down.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { packKeys, unpackKeys } from "../src/box-window.js";
import { fingerprintOf, fromBase64, toBase64, unwrapAsOwner, wrapForOwner } from "../src/seal.js";

// asked: the text of the box. saved: the own key as tools/box-keys.mjs showed it. Gives
// the text that goes back.
export async function reopen(asked, saved) {
  const [, ownKey, mark] = /^([^.]+\.[^.]+)\.([0-9a-f]{20})$/.exec(String(saved).trim()) || [];
  if (!mark) throw new Error("That is not the whole of your own key");
  const { to, rows } = unpackKeys("asked", asked);
  if ((await fingerprintOf(to)).replaceAll("-", "") !== mark) throw new Error("STOP: this text does not come from your box. Somebody else wants to read what is in it. Do not go on, and do not paste your key anywhere");
  if (!Array.isArray(rows) || !rows.length || rows.length > 50) throw new Error("There is no key in that text");
  const out = [];
  for (const [id, locked] of rows) {
    const key = await unwrapAsOwner(fromBase64(locked), ownKey, String(Number(id)));
    out.push([Number(id), toBase64(await wrapForOwner(key, to, `back|${Number(id)}`))]);
  }
  return packKeys("given", { v: 1, rows: out });
}

async function main() {
  // What is typed is not shown: the key would stay on the screen.
  let hidden = false;
  const out = new Writable({ write: (part, how, done) => (hidden || process.stdout.write(part), done()) });
  // terminal: a pasted text can be longer than a line of the terminal takes otherwise.
  const lines = createInterface({ input: process.stdin, output: out, terminal: true });
  const ask = (words, hide) =>
    new Promise((resolve) => {
      process.stdout.write(words);
      hidden = hide;
      lines.question("", (said) => {
        hidden = false;
        process.stdout.write("\n");
        resolve(said.trim());
      });
    });
  try {
    const asked = await ask("Paste the first text from the box, then press Enter (it is not shown):\n", true);
    const own = await ask("Paste your own key, then press Enter (it is not shown):\n", true);
    const back = await reopen(asked, own).catch((err) => {
      if (/^STOP/.test(err.message)) throw err;
      throw new Error(`That did not work. Either the key belongs to another box, or a text is not whole. (${err.message})`);
    });
    console.log(`Paste this into the box:\n\n${back}\n`);
  } finally {
    lines.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
