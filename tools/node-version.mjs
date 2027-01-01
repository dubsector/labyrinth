// Says in plain words when this Node is too old for the keys of the vault. Before 24.18 it
// can make a quantum-safe key, but not hand it out to be saved.
const NEEDS = [24, 18];
export function oldNode(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  if (major > NEEDS[0] || (major === NEEDS[0] && minor >= NEEDS[1])) return "";
  return `This needs Node ${NEEDS.join(".")} or newer, and you have ${version}. Get the newest Node 24 from https://nodejs.org, open a new window and run this again. Nothing was made or changed.`;
}
