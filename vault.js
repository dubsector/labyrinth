// The vault as a Worker of its own (src/vault.js says what it is). It has three sides:
//
// The entrypoint "add", which only a service binding of the same account reaches, is
// where payloads are put in. The entrypoint "show" gives the dashboard the text of one that
// a trap caught (src/vault-show.js). The address of the Worker, on workers.dev, is the window
// in which its owner reads one of them.
//
// It belongs on no domain of a site, and no other Worker gets its database or its
// secrets. wrangler.vault.toml has the settings, and tools/vault-keys.mjs makes the keys.
import { vaultWindow } from "./src/vault-window.js";

export { add } from "./src/vault.js";
export { show } from "./src/vault-show.js";

export default {
  async fetch(request, env, ctx) {
    try {
      return await vaultWindow(request, env, ctx);
    } catch (err) {
      console.log("the vault", "the window failed:", err instanceof Error ? err.name : "error");
      return new Response("Something went wrong.\n", { status: 500, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
  },
  // Only while old payloads are being moved in, or another vault is copied into this one.
  async scheduled(controller, env) {
    if (env.LABYRINTH_VAULT_OLD_DB) {
      const { copySome } = await import("./src/vault-copy.js");
      console.log("the vault", "copying in:", await copySome(env).catch((err) => `failed: ${err instanceof Error ? err.name : "error"}`));
    }
    if (!env.LABYRINTH_OLD_DB) return;
    const { moveSome } = await import("./src/vault-move.js");
    console.log("the vault", "moving in:", await moveSome(env, controller.scheduledTime || Date.now()).catch((err) => `failed: ${err instanceof Error ? err.name : "error"}`));
  },
};
