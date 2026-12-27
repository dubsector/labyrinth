// What the maze may try. A part is a module of the maze or another piece of it, a place is
// one thing in it that can differ, and a choice is one of the ways written down for it,
// numbered from 0. Choice 0 is always the way it was before there were any choices, and
// what everybody gets while nothing is tried.
//
// Nothing here is ever changed or renumbered: a number stands in the rows of visitors and
// in the research data for good. A new choice goes to the end. One that is not wanted any
// more gets `gone: true` and stays, so that whoever has it keeps it. Choice 0 never goes.
//
//   PARTS[part]: { no, name, busy, row, places }
//     no      its number in the recorded rows (trials.js, codeOf), 1 to 31, never used twice
//     name    as the owner reads it
//     busy    all of its places are tried at once; otherwise one after the other, in this order
//     row     a visitor's choices are kept in its row in the database (memory.js). A part without
//             one has a single place, and its lists have no kinds of bots of their own
//   a place: { id, name, needs, like?, choices }, four at the most in a part
//     needs   what has to be there at a host, or the place is off there. Each is the name of a
//             switch (features.js), or several in a list, of which one is enough
//     like    places with the same word are alike: what won at one may be taken over at another
//   a choice: { since, say, value, first?, gone? }
//     since   the version of the maze it came with
//     say     what it is, as the owner reads it
//     value   what the part goes by, always read with valueOf()
//     first   the words it was written down with, where `say` is less exact since. It is the
//             same choice, so its mark in the records goes by these (printOf in trials.js)
//
// This file is only data and imports nothing. trials.js does the picking.

const NEW = "0.47.0";
// [what it is, value], each with the version it came with, and the words it had at first.
const since = (version, ...list) => list.map(([say, value, first]) => ({ since: version, say, value, ...(first && { first }) }));

// Until where an answer goes out at once: false is the way all of them do it, a little at a
// time. true: everything up to the end of the last planted line first, and then the rest.
const LEAD = () => ({ id: "lead", name: "What comes first", needs: [], like: "lead", choices: since(NEW, ["bit by bit from the start", false], ["up to the last planted line at once", true]) });
// The waits, in thousandths of a second. What it takes is up to three tenths more or less (manner.js).
const WAIT = (name, ...list) => ({ id: "wait", name, needs: [], choices: since(NEW, ...list) });
// The parts that had several ways before: `value` is a copy of the entry in the module's own
// list, and its number there is the number here. The module goes on reading its own list.
const WAY = (...list) => [{ id: "way", name: "How it goes", needs: [], choices: since(NEW, ...list) }];

export const PARTS = {
  // The answer on the domain itself that sends on to the old server (sentToOld in old.js).
  // 0: at once. Else held for so long, with nothing sent before.
  sent: { no: 1, name: "Way to the old server", busy: true, row: false, places: [WAIT("How long the redirect takes", ["at once", 0], ["after about 5 seconds", 5000])] },
  old: {
    no: 2, name: "Old server", busy: true, row: true,
    places: [
      // The front page is not among them.
      WAIT("How long a file takes", ["about 8 seconds", 8000], ["about 12 seconds", 12000], ["about 16 seconds", 16000]),
      // The value is what pointersIn() in files.js calls the variant, for the settings page only.
      { id: "names", name: "What the settings page names", needs: ["api", ["backup", "ci"], ["line", "code"]], choices: since(NEW, ["the key", 0], ["the backup and the builds", 1], ["the waiting line and the code", 2]) },
      LEAD(),
    ],
  },
  // The line below the planted password in .env and in JSON files (lures.js). "vault":
  // VAULT_PATH=/mcp as it was, "api": API_URL with the address of the company's API.
  files: { no: 3, name: "Files", busy: true, row: false, places: [{ id: "beside", name: "What stands next to the key", needs: ["api"], choices: since(NEW, ["the path of the vault", "vault"], ["the address of the API", "api"]) }] },
  // "own": the door that the name has in onward.js. "signin": /login, whatever its door is.
  onward: { no: 4, name: "Names that send on", busy: true, row: false, places: [{ id: "door", name: "Where a name sends on to", needs: ["signin"], choices: since(NEW, ["straight to its door", "own"], ["to the staff sign-in first", "signin"]) }] },
  map: { no: 5, name: "Source map", busy: false, row: true, places: [WAIT("How long the map takes", ["about 5 seconds", 5000], ["about 10 seconds", 10000]), LEAD()] },
  vite: { no: 6, name: "Development server", busy: false, row: true, places: [WAIT("How long a file takes", ["about 5 seconds", 5000], ["about 16 seconds", 16000]), LEAD()] },
  line: {
    no: 7, name: "Waiting line", busy: false, row: true,
    places: WAY(
      ["a short line, sent back at look 4, about 5 seconds an answer", { start: 9, back: 4, holdMs: 5000 }],
      ["a longer line, sent back at look 9, about 5 seconds an answer", { start: 14, back: 9, holdMs: 5000 }],
      ["a long line, sent back at look 6, about 5 seconds an answer", { start: 31, back: 6, holdMs: 5000 }],
      ["a longer line, sent back at look 5, about 8 seconds an answer", { start: 14, back: 5, holdMs: 8000 }]
    ),
  },
  // How long it is until a question, and how long a key lasts (renew), is only about what is
  // written down: each installation has numbers of its own near these, the longer one always
  // the longer one (waits.js).
  ask: {
    no: 8, name: "Approval by a colleague", busy: false, row: true,
    places: WAY(
      ["a question about every 2 minutes, the ticket first, about 5 seconds an answer", { wait: 120, holdMs: 5000, ticket: "first" }, "a question every 2 minutes, the ticket first, about 5 seconds an answer"],
      ["a question about every minute, the ticket last, about 5 seconds an answer", { wait: 60, holdMs: 5000, ticket: "last" }, "a question every minute, the ticket last, about 5 seconds an answer"],
      ["a question about every 2 minutes, the ticket last, about 8 seconds an answer", { wait: 120, holdMs: 8000, ticket: "last" }, "a question every 2 minutes, the ticket last, about 8 seconds an answer"]
    ),
  },
  shell: {
    no: 9, name: "Command line", busy: false, row: true,
    places: WAY(
      ["about 2 seconds, the key is in the settings of the application", { holdMs: 2000, keyFile: "ini" }],
      ["about 3 seconds, the key is in the .env file", { holdMs: 3000, keyFile: "env" }],
      ["about 4 seconds, the key is in a copy of the settings", { holdMs: 4000, keyFile: "bak" }]
    ),
  },
  cloud: {
    no: 10, name: "Cloud keys", busy: false, row: true,
    places: WAY(["the key was made for the old list of customers", "customers-old.csv"], ["the key was made for the import settings", "import.ini"], ["the key was made for the list of staff", "staff.csv"]),
  },
  circle: {
    no: 11, name: "Circle of keys", busy: false, row: true,
    places: WAY(
      ["about 5 seconds, sends to staging first", { holdMs: 5000, order: ["staging", "code"] }],
      ["about 6.5 seconds, sends to the code first", { holdMs: 6500, order: ["code", "staging"] }],
      ["about 8 seconds, sends to staging first", { holdMs: 8000, order: ["staging", "code"] }]
    ),
  },
  renew: {
    no: 12, name: "Key that runs out", busy: false, row: true,
    places: WAY(
      ["a key lasts about 3 minutes, a page takes about 5 seconds, a new key about 20", { good: 180, holdMs: 5000, renewMs: 20000 }, "a key lasts 3 minutes, a page takes about 5 seconds, a new key about 20"],
      ["a key lasts about 2 minutes, a page takes about 5 seconds, a new key about 20", { good: 120, holdMs: 5000, renewMs: 20000 }, "a key lasts 2 minutes, a page takes about 5 seconds, a new key about 20"],
      ["a key lasts about 2 minutes, a page takes about 8 seconds, a new key about 12", { good: 120, holdMs: 8000, renewMs: 12000 }, "a key lasts 2 minutes, a page takes about 8 seconds, a new key about 12"]
    ),
  },
  import: {
    no: 13, name: "Import box", busy: false, row: true,
    places: WAY(["the third spelling of an address gets through", { passes: 3 }], ["the second spelling of an address gets through", { passes: 2 }], ["the fourth spelling of an address gets through", { passes: 4 }]),
  },
  assist: {
    no: 14, name: "Support assistant", busy: false, row: true,
    places: WAY(
      ["about 3 seconds, shows everything at try 8", { holdMs: 3000, unsure: 3, some: 5, all: 8 }],
      ["about 4.5 seconds, shows everything at try 10", { holdMs: 4500, unsure: 4, some: 7, all: 10 }],
      ["about 6 seconds, shows everything at try 13", { holdMs: 6000, unsure: 5, some: 9, all: 13 }]
    ),
  },
};

// All places by their key, "old.wait": { key, part, id, at, row, busy, name, needs, like, choices }.
// `at` is where the place stands in its part, from 0: it is c1 to c4 and p1 to p4 in the
// tables, there from 1. In the order in which they are tried.
export const PLACES = Object.fromEntries(
  Object.entries(PARTS).flatMap(([part, { row, busy, places }]) => places.map((place, at) => [`${part}.${place.id}`, { like: "", ...place, key: `${part}.${place.id}`, part, at, row, busy }]))
);
export const placeOf = (key) => (Object.hasOwn(PLACES, key) ? PLACES[key] : null);

// What a part goes by. A number there is no choice for gives choice 0, and a place there is
// none of gives undefined.
export function valueOf(part, id, choice) {
  const place = placeOf(`${part}.${id}`);
  return place ? ((Number.isInteger(choice) && place.choices[choice]) || place.choices[0]).value : undefined;
}
