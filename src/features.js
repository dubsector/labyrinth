// What a made-up company has, one switch for each (wizard.js). One that is off
// answers "not found", like a site that never had it. A company says which are off
// in its story, so all that are not named there are on.
//
// Every answer of the Maze goes out through serve() in trap.js, which asks here
// what the answer belongs to. So no address can be forgotten.
import { world } from "./world.js";

export const isOff = (id) => Boolean(world.story) && (world.story.off || []).includes(id);

// Those that are a name of their own, by the word in front of the domain (parts.js).
const NAMES = new Set(["api", "mail", "docs", "staging", "backup", "ci", "status", "old", "portal"]);
export const nameIsOff = (part) => NAMES.has(part) && isOff(part);

const BY_FAMILY = {
  exchange: "mail", portal: "portal", signin: "signin", inside: "signin", repo: "code", registry: "registry", settings: "settings",
  backups: "backup", builds: "ci", api: "api", graphql: "api", line: "line", map: "map", ask: "ask", old: "old", shell: "shell", vite: "vite", cloud: "cloud", circle: "circle", renew: "renew", import: "import", assist: "assist", blog: "blog", onward: "onward",
};
const CODE = /\.git(?:\/|$)/;
// The feature an answer belongs to, or "" for what every site with a trap has.
export function featureOf({ kind, family }, pathname, isFile) {
  if (kind === "exploit") return "";
  if (family && Object.hasOwn(BY_FAMILY, family)) return BY_FAMILY[family];
  if (kind === "mail") return "mail";
  if (kind === "rest") return "api";
  if (kind === "trail") return "docs";
  if (CODE.test(pathname.toLowerCase())) return "code";
  return isFile && kind !== "company" && kind !== "front" ? "files" : "";
}
