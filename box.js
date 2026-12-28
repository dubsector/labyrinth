// The box as a Worker of its own (src/box.js says what it is). It has two sides:
//
// The entrypoint "add", which only a service binding of the same account reaches, is
// where payloads are put in. The address of the Worker, on workers.dev, is the window
// in which its owner reads one of them.
//
// It belongs on no domain of a site, and no other Worker gets its database or its
// secrets. wrangler.box.toml has the settings, and tools/box-keys.mjs makes the keys.
import { boxWindow } from "./src/box-window.js";

export { add } from "./src/box.js";

export default {
  async fetch(request, env, ctx) {
    try {
      return await boxWindow(request, env, ctx);
    } catch (err) {
      console.log("the box", "the window failed:", err instanceof Error ? err.name : "error");
      return new Response("Something went wrong.\n", { status: 500, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
  },
  // Only while old payloads are being moved in.
  async scheduled(controller, env) {
    const { moveSome } = await import("./src/box-move.js");
    console.log("the box", "moving in:", await moveSome(env, controller.scheduledTime || Date.now()).catch((err) => `failed: ${err instanceof Error ? err.name : "error"}`));
  },
};
