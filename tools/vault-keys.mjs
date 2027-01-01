#!/usr/bin/env node
// Makes the keys of the vault (src/vault.js) and hands them to its Worker. Run it once, on a
// computer of your own:
//
//     node tools/vault-keys.mjs --config wrangler.vault.private.toml --dashboard wrangler.private.toml
//
// It needs Node 24.18 or newer: `node -v` says which one you have.
//
// Two things are shown on the screen, once, and written down nowhere: your own key, which
// belongs in your password manager, and a setup key to make your passkeys with, which is
// good for an hour. All others go straight to Cloudflare as secrets, and nobody sees them.
//
//     --passkey   a new setup key, when the hour is over or to add up to two more passkeys
//     --lost      the same when they are lost: the first new one replaces all the old ones
//     --tickets   only a new pair for the dashboard's tickets
//     --check KEY in place of --dashboard, for the vault of another Cloudflare account. The
//                 key is public, and stands in Settings, Accounts of the dashboard.
//     --profile NAME   the login of wrangler to use, when you have several
//
// Whoever can do this is signed in to your Cloudflare account, so that sign-in is what
// guards the way back.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { setupMark } from "../src/passkey.js";
import { fingerprintOf, makePair, sealRow, openAsOwner } from "../src/seal.js";
import { makeTicketPair } from "../src/tickets.js";
import { oldNode } from "./node-version.mjs";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const base32 = (bytes) => {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) || []).map((five) => LETTERS[parseInt(five.padEnd(5, "0"), 2)]).join("");
};
// The own key as it is saved: with the fingerprint of the vault's key at its end, so that
// vault-open.mjs opens keys for this vault and for nobody else.
export const forSaving = async (ownKey, vaultKey) => `${ownKey}.${(await fingerprintOf(vaultKey)).replaceAll("-", "")}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

// Everything there is, made new: { owner, saved, fingerprint, setup, vault: { name: value }, dashboard }.
export async function makeAll(seconds = nowSeconds()) {
  const owner = await makePair();
  const own = await makePair();
  const tickets = await makeTicketPair();
  const setup = base32(randomBytes(20));
  const secret = randomBytes(48).toString("base64url");
  // Tried before anything is given away.
  const data = new Uint8Array([1, 2, 3]);
  const row = await sealRow(data, { publicKey: owner.public, secret, about: "a test", open: false });
  if ((await openAsOwner(row, owner.private, "a test")).join() !== data.join()) throw new Error("the new key does not open what it locks");
  return {
    owner: owner.private,
    saved: await forSaving(owner.private, own.public),
    fingerprint: await fingerprintOf(owner.public),
    setup,
    vault: { LABYRINTH_VAULT_OWNER_KEY: owner.public, LABYRINTH_VAULT_SECRET: secret, LABYRINTH_VAULT_PAIR: `${own.private} ${own.public}`, LABYRINTH_VAULT_TICKETS: tickets.public, LABYRINTH_VAULT_SETUP: await setupMark(setup, false, seconds) },
    dashboard: { LABYRINTH_VAULT_SIGN: tickets.private },
  };
}

let login = [];
export const wrangler = (args, input) => spawnSync("npx", ["wrangler", ...args, ...login], { input, encoding: "utf8", shell: process.platform === "win32", stdio: ["pipe", "pipe", "pipe"] });
export function give(config, secrets) {
  for (const [name, value] of Object.entries(secrets)) {
    const done = wrangler(["secret", "put", name, "--config", config], value);
    if (done.status !== 0) throw new Error(`Cloudflare did not take ${name}: ${String(done.stderr || done.stdout).trim().split("\n").slice(-3).join(" ")}`);
    console.log(`  ${name} is with Cloudflare`);
  }
}

async function main() {
  if (oldNode()) throw new Error(oldNode());
  const args = process.argv.slice(2);
  const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : "");
  const [config, dashboard] = [after("--config"), after("--dashboard")];
  const [lost, tickets] = [args.includes("--lost"), args.includes("--tickets")];
  const only = lost || args.includes("--passkey");
  const check = after("--check");
  const profile = after("--profile");
  // They go through a shell, so neither may be more than it looks.
  if (args.includes("--check") && (!/^check1\.[\w-]{43}$/.test(check || "") || dashboard)) throw new Error("Give the whole key after --check, as Settings, Accounts shows it, and no --dashboard with it");
  if (args.includes("--profile") && !/^[\w-]{1,40}$/.test(profile || "")) throw new Error("Give the name of the login after --profile");
  login = profile ? ["--profile", profile] : [];
  if (!config || (!only && !dashboard && !check)) {
    console.log("node tools/vault-keys.mjs --config wrangler.vault.private.toml --dashboard wrangler.private.toml [--passkey | --lost | --tickets]\nFor the vault of another account: --check KEY in place of --dashboard, and --profile NAME");
    process.exitCode = 1;
    return;
  }
  const listed = wrangler(["secret", "list", "--config", config]);
  const there = listed.status === 0 && /LABYRINTH_VAULT_SECRET/.test(listed.stdout);
  if (there && !only && !tickets) throw new Error("This vault has its keys already. New ones would shut away everything that is in it. For a new passkey, add --passkey, or --lost when all are lost");
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const all = await makeAll();
  if (check) all.vault.LABYRINTH_VAULT_TICKETS = check;
  const showSetup = () => console.log(`\nThe setup key for your passkeys. Open any payload from the dashboard, and the vault asks for it.\nIt is good for two passkeys and for one hour from now, and is shown only now.\nWhen the hour is over, run this again with --passkey.\n\n  ${all.setup.match(/.{4}/g).join(" ")}\n`);
  try {
    if (only) {
      give(config, { LABYRINTH_VAULT_SETUP: await setupMark(all.setup, lost, nowSeconds()) });
      showSetup();
    } else if (tickets) {
      give(config, { LABYRINTH_VAULT_TICKETS: all.vault.LABYRINTH_VAULT_TICKETS });
      if (!check) give(dashboard, all.dashboard);
    } else {
      console.log(`\nYour own key. Put it in your password manager, all of it, with the fingerprint. It is shown only now.\nWithout it nobody can ever open what a real person may have sent, not even you.\n\n${all.saved}\n\nFingerprint: ${all.fingerprint}\n`);
      for (;;) if ((await lines.question("When it is saved, type the last four signs of the key you saved: ")).trim() === all.saved.slice(-4)) break;
      // The hour starts now, and not while the key was being saved.
      give(config, { ...all.vault, LABYRINTH_VAULT_SETUP: await setupMark(all.setup, false, nowSeconds()) });
      if (!check) give(dashboard, all.dashboard);
      showSetup();
    }
    console.log("\nDone. Close this window when you no longer need what is on it.");
  } finally {
    lines.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
