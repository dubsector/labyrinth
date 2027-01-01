#!/usr/bin/env node
// For whoever set up the vault when it was called "the box" (CHANGELOG.md has all steps).
// Gives the new vault the secrets that lock its rows, so that everything goes on opening and
// your own key stays as it is:
//
//     node tools/vault-from-box.mjs --box wrangler.box.private.toml --at https://labyrinth-box.<you>.workers.dev \
//       --config wrangler.vault.private.toml --dashboard wrangler.private.toml
//
// It needs Node 24.18 or newer: `node -v` says which one you have. from-box.js has to be
// deployed as the old Worker before. The secrets come here locked for a key made for this
// one run, go straight on to Cloudflare, and are neither shown nor written down.
import { pathToFileURL } from "node:url";
import { fromBase64, makePair, openAsOwner } from "../src/seal.js";
import { makeTicketPair } from "../src/tickets.js";
import { HANDED } from "../from-box.js";
import { give, wrangler } from "./vault-keys.mjs";
import { oldNode } from "./node-version.mjs";

// What from-box.js answered, opened: { name: value } of the three.
export async function handedOver(answer, privateKey) {
  const [sealed, owner] = String(answer).trim().split(".").map(fromBase64);
  const all = JSON.parse(new TextDecoder().decode(await openAsOwner({ sealed, owner }, privateKey, "handover")));
  if (HANDED.some((name) => typeof all[name] !== "string" || !all[name])) throw new Error("The old Worker lacks one of its secrets");
  return Object.fromEntries(HANDED.map((name) => [name, all[name]]));
}

async function main() {
  if (oldNode()) throw new Error(oldNode());
  const args = process.argv.slice(2);
  const [box, at, config, dashboard] = ["--box", "--at", "--config", "--dashboard"].map((name) => (args.includes(name) ? args[args.indexOf(name) + 1] : ""));
  if (!box || !/^https:\/\//.test(at || "") || !config || !dashboard) throw new Error("node tools/vault-from-box.mjs --box wrangler.box.private.toml --at https://labyrinth-box.<you>.workers.dev --config wrangler.vault.private.toml --dashboard wrangler.private.toml");
  const listed = wrangler(["secret", "list", "--config", config]);
  if (listed.status === 0 && /LABYRINTH_VAULT_SECRET/.test(listed.stdout)) throw new Error("The new vault has its keys already, so nothing was changed");
  // One that was never deployed has no list yet, and that is as it should be.
  if (listed.status !== 0 && !/10007|does not exist|not found/i.test(`${listed.stdout}${listed.stderr}`)) throw new Error("It could not be seen whether the new vault has its keys already, so nothing was changed. Is wrangler signed in? Try again");
  const once = await makePair();
  give(box, { LABYRINTH_BOX_HANDOVER: once.public });
  try {
    let all = null;
    // It takes a moment until the old Worker has the key everywhere.
    for (let i = 0; i < 20 && !all; i++) {
      if (i) await new Promise((done) => setTimeout(done, 3000));
      all = await fetch(new URL("/handover", at), { cache: "no-store", redirect: "error" }).then(async (res) => (res.ok ? handedOver(await res.text(), once.private) : null)).catch(() => null);
    }
    if (!all) throw new Error("The old Worker handed nothing over. Is from-box.js deployed as it, and is the address right? Nothing was changed");
    const tickets = await makeTicketPair();
    // The one by which this tool sees that all is done goes last.
    const { LABYRINTH_VAULT_SECRET, ...others } = all;
    give(dashboard, { LABYRINTH_VAULT_SIGN: tickets.private });
    give(config, { ...others, LABYRINTH_VAULT_TICKETS: tickets.public, LABYRINTH_VAULT_SECRET });
    console.log("\nDone. Your own key is the same as before. New passkeys come at the end, with tools/vault-keys.mjs --passkey.");
  } finally {
    const gone = wrangler(["secret", "delete", "LABYRINTH_BOX_HANDOVER", "--config", box], "y\n");
    console.log(gone.status === 0 ? "  LABYRINTH_BOX_HANDOVER is deleted again" : "  LABYRINTH_BOX_HANDOVER could not be deleted. It does no harm: only this run could have used it. Delete it by hand");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
