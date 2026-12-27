// The modules of the maze have each sentence in several wordings, and a company settles on
// one (src/wording.js). A test that reads them has the first of each. That all of a row say
// the same is for wording.test.mjs to see.
export function plainWords(...tables) {
  for (const rows of tables) for (const id of Object.keys(rows)) rows[id].length = 1;
}
