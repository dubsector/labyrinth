// Makes the pair of keys for a Labyrinth in another Cloudflare account:
//
//     node tools/account-key.mjs lab.example.com
//
// with the address of your dashboard and its path, as Settings, Accounts shows it. The first line it
// prints goes into the dashboard, under Settings, Accounts. The second is the secret
// LABYRINTH_LINK of the Worker in the other account. It is shown this once and saved
// nowhere: if it gets lost, make a new pair.
import { freshPair, readLink } from "../src/link.js";

const address = String(process.argv[2] || "").trim().replace(/^https:\/\//i, "").replace(/\/+$/, "").replace(/^[^/]+/, (host) => host.toLowerCase());
const { open, secret } = await freshPair();
const link = `${open}.${secret}@${address}`;
if (!readLink(link)) {
  console.error("Give the address of your dashboard, like: node tools/account-key.mjs lab.example.com");
  process.exit(1);
}
console.log(`Public key, for the dashboard (Settings, Accounts):\n${open}\n\nLABYRINTH_LINK, a secret for the Worker in the other account:\n${link}`);
