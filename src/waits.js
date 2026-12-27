// The times the maze names and keeps to. This code is public, so a number that every
// installation answers with would find all of them in one search: "retry-after: 900", or
// a key that is good for 180 seconds. Each installation has numbers of its own here,
// settled for good by its secret and the name (world.js), and whoever says one of them, in
// a text, a header or a document, asks for it here.
//
// Each list has the number that everybody had until 0.47.0 in the middle, and that is also
// what the list comes to on average. No other is more than a third away from it, so a
// visitor is held about as long as before. An installation without any secret has the
// one in the middle.
//
// A number may differ from what a visitor was told before an update. What it was told is
// remembered with it (line.js, cloud.js, renew.js) or in its pass (signin.js, jobs.js), and holds.
//
// Not here, as others have these numbers too and another one would stand out: the day a
// token of the API is good for, what the storage of a cloud says of itself, the settings
// of PHP on the old server, and whatever ends "tomorrow".
import { oneFor } from "./wording.js";
import { world } from "./world.js";

const minutes = (...list) => list.map((n) => 60 * n);
const HALF_MINUTE = [20, 25, 30, 35, 40];
const MINUTE = [40, 45, 60, 75, 80];
const HOUR = minutes(40, 45, 60, 75, 80);

// In seconds, but for the two that are counted.
export const WAITS = {
  look: HALF_MINUTE, //                      until the next look at the waiting line or an import
  job: HALF_MINUTE, //                       and at an export that is being prepared
  poll: HALF_MINUTE, //                      and at a job of the tool server
  loading: HALF_MINUTE, //                   until a model may be loaded
  primary: HALF_MINUTE, //                   until a change by GraphQL may be tried again
  restore: MINUTE, //                        until a file may be back from the archive
  shut: MINUTE, //                           the end of a window in which a model server turns all away
  window: minutes(8, 9, 10, 11, 12), //      how long such a window is
  index: [90, 100, 120, 140, 150], //        until the mail can be searched
  pages: [240, 300, 360], //                 how long a page of the company's site may be kept
  busy: minutes(8, 9, 10, 11, 12), //        where a decoy may not go out for now
  full: HOUR, //                             past the limit for the day
  ticket: minutes(7, 8, 10, 12, 13), //      between the two steps of the staff sign-in
  staff: HOUR, //                            how long the staff stay signed in
  customer: HOUR, //                         and a customer
  lease: HOUR, //                            and what the vault says of a secret
  locked: minutes(10, 12, 15, 18, 20), //    after too many wrong passwords
  barred: minutes(20, 25, 30, 35, 40), //    after three wrong codes
  tries: [8, 9, 10, 11, 12], //              how many wrong passwords are too many
  ready: [8, 9, 10, 11, 12], //              after about how many minutes an export is there
};
// Those that differ between the ways of a module (places.js), always as a pair: within one
// installation the long one stays the long one, and about as much longer as it was.
export const PAIRS = {
  ask: [[90, 45], [120, 60], [150, 75]], //                               until the colleague writes back
  renew: [[150, 90], [150, 100], [180, 120], [210, 140], [210, 150]], //  how long a key is good for
};

const middle = (list) => list[(list.length - 1) / 2];
// `turn` is a number from the secret and the name. The world in force has one, and one
// without a seed gets it from the key, where there is one.
const drawn = (id, list, turn = world.turn || world.salt) => (turn ? oneFor(`wait|${id}`, list, turn) : middle(list));
export const waitOf = (id, turn) => drawn(id, WAITS[id], turn);
// The same for a way of a module, by the seconds that are written down for it there.
export const wayWait = (id, was, turn) => drawn(id, PAIRS[id], turn)[middle(PAIRS[id]).indexOf(was)];

const WORDS = { 8: "eight", 9: "nine", 10: "ten", 11: "eleven", 12: "twelve", 15: "fifteen", 18: "eighteen", 20: "twenty" };
export const inWords = (n) => WORDS[n] || String(n);

// The pages of a company are saved when it is made (company-texts.js), with the numbers
// that everybody had. What they say of the maze is put right when they are handed out.
export const SAID = [
  ["After ten wrong tries the page is closed for a quarter of an hour.", (turn) => `After ${inWords(waitOf("tries", turn))} wrong tries the page is closed for ${waitOf("locked", turn) === 900 ? "a quarter of an hour" : `${inWords(waitOf("locked", turn) / 60)} minutes`}.`],
  ["in the background, which takes about ten minutes.", (turn) => `in the background, which takes about ${inWords(waitOf("ready", turn))} minutes.`],
  ["the file is ready after about ten minutes.", (turn) => `the file is ready after about ${inWords(waitOf("ready", turn))} minutes.`],
];
export const putRight = (html, turn) => SAID.reduce((text, [was, now]) => text.replaceAll(was, () => now(turn)), html);
