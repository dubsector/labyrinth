// Labyrinth as a Worker of its own. It does two jobs:
//
// On its own host (LABYRINTH_DASHBOARD_HOST) it is the dashboard and the
// learning, and it traps whatever probes that host.
//
// On any other host it stands in front of a site, with nothing added to the
// site itself: a Cloudflare route (see wrangler.toml) sends it the site's
// requests, it hands each one on untouched, and only if the site answers 404
// does a scanner get a decoy instead.
import { withLabyrinth } from "./src/index.js";

// For the Workers of the owner's own sites, as a service binding with the entrypoint
// "lookups" (examples/site-wrangler.toml). It has no address.
export { lookups } from "./src/outside.js";
// For the vault, as a service binding with the entrypoint "told" (wrangler.vault.toml). It can
// only say what was opened there. This one has no address either.
export { told } from "./src/vault-link.js";

// The room behind the Live page. It is there once wrangler.toml binds it.
export { LiveRoom } from "./src/room.js";

const text = { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex, nofollow" };

// The one host that is this Worker's own. Everything else it is only standing
// in front of, so a setting that is missing or cannot be a host name must
// cost the dashboard, never a site: every request is then handed on. The one
// exception is a workers.dev address. No route can send a site's requests
// there, so with nothing set it is the Worker's own, which is how a freshly
// deployed dashboard answers before anybody has named its host.
function ownHost(env, hostname) {
  let host = String((env && (env.LABYRINTH_DASHBOARD_HOST || env.LABRYNTH_DASHBOARD_HOST)) || "").trim().toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host) return /[:\/\s]/.test(host) ? "" : host;
  let asked = String(hostname || "").toLowerCase();
  if (asked.endsWith(".")) asked = asked.slice(0, -1);
  return asked.endsWith(".workers.dev") ? asked : "";
}
const sameHost = (hostname, own) => {
  const asked = hostname.toLowerCase();
  return (asked.endsWith(".") ? asked.slice(0, -1) : asked) === own;
};

async function handOn(request) {
  try {
    return await fetch(request);
  } catch (err) {
    // The site could not be reached; say so plainly instead of failing.
    console.log("labyrinth", "could not reach the site:", String(err && err.message));
    return new Response("Bad gateway\n", { status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
}

const wrapped = withLabyrinth({
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!sameHost(url.hostname, ownHost(env, url.hostname))) return handOn(request);
    // Nothing on the dashboard's own host is for search engines, and every
    // answer from it says so itself (noindex). robots.txt lets crawlers in to
    // read that: an address they are forbidden to fetch can still be listed,
    // bare, when something links to it.
    if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow:\n", { headers: text });
    return new Response("Not found\n", { status: 404, headers: text });
  },
});

let warned = false;
export default {
  fetch(request, env, ctx) {
    let hostname = "";
    try {
      hostname = new URL(request.url).hostname;
    } catch {}
    if (!ownHost(env, hostname)) {
      if (!warned) console.log("labyrinth", "LABYRINTH_DASHBOARD_HOST is not set to a host name: handing this host's requests on, untrapped");
      warned = true;
      return handOn(request);
    }
    return wrapped.fetch(request, env, ctx);
  },
  scheduled: (controller, env, ctx) => wrapped.scheduled(controller, env, ctx),
};
