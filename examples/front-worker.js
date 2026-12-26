// A small Worker that sits in front of a whole site ("example.com/*") and
// passes everything on, looking only at the site's 404s. The dashboard Worker
// (worker.js) does this itself for any site routed to it; this is for running
// the trap as a Worker separate from the dashboard.
import { withLabyrinth } from "@dubsector/labyrinth";

export default withLabyrinth({
  fetch(request) {
    return fetch(request);
  },
});
