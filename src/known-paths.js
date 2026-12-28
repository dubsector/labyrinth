// What a path belongs to, where nobody needs to be asked: a few kinds that are always the
// same, and a path beside others that were looked up and all belong to one product.
//
// It only explains. An answer from here has no source, so it never counts as certain
// (decide.js) and traps nothing, and nothing of it is stored: take a rule out and it is gone.
const FIXED = [
  [/\/node_modules\/((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)\//i, ([, name]) => ({
    goes: `The package ${name} (Node.js)`,
    what: `A file from the package "${name}", which programs made with Node.js are built from. No website should hand these out, so somebody is checking whether this one shows its inner files.`,
  })],
  [/\/[^/]*\.env(?:\.[a-z0-9._-]+)?$/i, () => ({
    goes: "Settings file (.env)",
    what: "Files with this ending hold the private settings of a web application, often passwords and keys. Somebody is guessing at one that was left where anyone can read it.",
  })],
  [/^\/(?:wp|wordpress)\/$/i, () => ({
    goes: "WordPress (its usual folder)",
    what: "Many sites keep WordPress in a folder of this name. It is asked for to find out whether a site runs WordPress.",
    who: "both",
  })],
  [/^\/(?:[a-z0-9_-]+\/)?(?:wp-(?:json|admin|includes|content)|comments\/feed)\/(?:.*\/)?index\.php$/i, () => ({
    goes: "WordPress",
    what: "WordPress has nothing to show at this address, and its own pages never link to it. Somebody is checking for WordPress, or for a file left by an earlier break-in.",
  })],
];
const answer = ({ goes, what, who = "scanners" }) => ({ state: "found", goes: goes.slice(0, 80), what, who, sure: "medium", sources: [], rule: true });

// The folder a path is in, where that says something: two names deep at least.
export function folderOf(path) {
  const at = String(path).lastIndexOf("/");
  const folder = String(path).slice(0, at + 1);
  return folder.split("/").filter(Boolean).length >= 2 ? folder : "";
}
// "Medusa (online shop), admin login" is Medusa.
const product = (goes) => String(goes || "").split(/[(,:]/)[0].trim();
export const ALIKE = 2;

// paths: what looked.js keeps, by path.
export function knownPath(path, paths = {}) {
  for (const [re, say] of FIXED) {
    const match = re.exec(String(path));
    if (match) return answer(say(match));
  }
  const folder = folderOf(path);
  if (!folder) return null;
  const beside = Object.entries(paths).filter(([other, p]) => other !== path && folderOf(other) === folder && p.state === "found");
  const names = new Set(beside.map(([, p]) => product(p.goes).toLowerCase()));
  if (beside.length < ALIKE || names.size !== 1 || names.has("")) return null;
  if (beside.some(([, p]) => p.who !== "scanners" || p.sure === "low" || !(p.sources || []).length)) return null;
  const name = product(beside[0][1].goes);
  return answer({ goes: name, what: `It is in the same folder as ${beside.length} paths that were looked up, and all of them belong to ${name}.` });
}

// The answer to show: what was found out about this very path, or else what is known anyway.
export function answerFor(path, paths = {}) {
  const own = Object.hasOwn(paths, path) ? paths[path] : null;
  if (own && (own.state === "found" || own.state === "steered")) return own;
  return knownPath(path, paths) || own;
}
