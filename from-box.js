// The vault was called "the box" in Maze 0.52.0 and Dashboard 0.106.0 and 0.107.0, and so
// were its Worker and its settings. This is for whoever set it up then: the last version of that
// Worker, which goes on taking things in under its old name until the vault has all of it.
// CHANGELOG.md has the steps.
//
// It also hands its three secrets that lock the rows to tools/vault-from-box.mjs, as
// Cloudflare shows them to nobody: locked for the key which that tool has just made and has
// put here as a secret. Without one there is nothing to hand over.
import { sealRow, toBase64 } from "./src/seal.js";
import { add as adding } from "./src/vault.js";

const renamed = (env) => Object.fromEntries(Object.entries(env).map(([name, value]) => [name.replace(/^LABYRINTH_BOX/, "LABYRINTH_VAULT"), value]));
const HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" };
export const HANDED = ["LABYRINTH_VAULT_OWNER_KEY", "LABYRINTH_VAULT_SECRET", "LABYRINTH_VAULT_PAIR"];

export const add = { fetch: (request, env, ctx) => adding.fetch(request, renamed(env), ctx) };

export default {
  async fetch(request, env) {
    const to = String(env.LABYRINTH_BOX_HANDOVER || "").trim();
    if (request.method !== "GET" || new URL(request.url).pathname !== "/handover" || !to) return new Response("The box is the vault now. Open payloads from the Payloads page of the dashboard.\n", { status: 404, headers: HEADERS });
    try {
      const all = renamed(env);
      const said = new TextEncoder().encode(JSON.stringify(Object.fromEntries(HANDED.map((name) => [name, all[name]]))));
      // secret: only for a second key that this kind of row does not get.
      const { sealed, owner } = await sealRow(said, { publicKey: to, secret: env.LABYRINTH_BOX_SECRET, about: "handover", open: false });
      return new Response(`${toBase64(sealed)}.${toBase64(owner)}`, { headers: HEADERS });
    } catch (err) {
      console.log("the box", "nothing handed over:", err instanceof Error ? err.name : "error");
      return new Response("Something went wrong.\n", { status: 500, headers: HEADERS });
    }
  },
};
