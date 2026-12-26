// A site that already has a Worker: wrap what it exports.
//
//   npm install https://github.com/dubsector/labyrinth/archive/refs/tags/trap-v0.5.2.tar.gz
//
// Labyrinth only looks at requests this handler answers with a 404, so nothing
// the site really serves can be shadowed or slowed.
import { withLabyrinth } from "@dubsector/labyrinth";

export default withLabyrinth({
  async fetch(request, env, ctx) {
    // ... the site's own routes ...
    return env.ASSETS.fetch(request);
  },
});
