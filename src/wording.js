// The same thing in other words. This code is public, so a sentence that stands in it once
// would find every installation in one search. The modules of the maze keep their sentences
// in rows, and a company settles on one from each row by its own salt (world.js), for good.
//
// In them {name} is something that is put in. Each one of a row says the same: a bot that
// is in the middle of something is told nothing else than before.
import { world } from "./world.js";

function turnOf(id, salt) {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}
export const oneFor = (id, list, salt = world.salt) => list[turnOf(id, salt) % list.length];
//   rows: { id: [sentences] }. Returns a function of the id and of what is put in.
export const wording = (rows, about) => (id, values = {}) => oneFor(`${about}|${id}`, rows[id]).replace(/\{(\w+)\}/g, (_, name) => values[name]);
// How many records a page of a list has. All lists of the API have the same.
export const PAGE_SIZES = [20, 24, 25, 30];
export const perPage = () => oneFor("per page", PAGE_SIZES);
