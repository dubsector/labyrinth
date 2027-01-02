// A code that is only described in words, at the two sign-ins of a made-up company
// (signin.js, portal.js). A script is fast and cannot understand a sentence. A person
// understands one and is not fast. Whoever understands a long text and answers it in less
// time than a person needs to read it is most likely a language model.
//
//   - Whoever shows one of our planted passwords gets a second step with the text. Who
//     ignores it gets what it got before: the backup codes go on working.
//   - The text is information about an account. It speaks to nobody and asks for nothing.
//   - The answer is never written. The text has four dates in words, and says of which the
//     day and of which the month make the code.
//   - Which dates, and which of them count, differs for each network, host and week, and
//     is worked out from the secret, so nothing is stored to check an answer.
//   - Only the first answer of the right shape counts. When the text was first shown and
//     what came of it is one small row (noteClue in memory.js).
//
// This code is public, and so are the samples below. A company can have sentences of its
// own in its story (`clues`), which are held to the same rules. Only those can say that it
// was most likely an AI: a program can be written for the samples, which solves them at once.
import { hmac } from "./hmac.js";
import { networkOf } from "./budget.js";
import { numbers } from "./world.js";

const WEEK = 7 * 86400;
export const weekOf = (seconds) => Math.floor(seconds / WEEK);
const text = new TextEncoder();
const mac = (secret, said) => hmac(secret, text.encode(`clue|${said}`));
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// A number for the network that asks, another one at each host and in each week. It says
// nothing about the address, and is what the row goes by.
export const clueTag = (secret, host, ip, week) => hex(mac(secret, `network|${host}|${week}|${networkOf(ip)}`).subarray(0, 8));

// ---- the sentences ------------------------------------------------------------------

// { say: [paragraphs], facts: [{ name, line }] }. In the paragraphs stand {day} and {month},
// the names of the two facts that make the code, and {1} to {4}, the lines of the four
// that are drawn, in any order. {date} is where a line has its date.
const SAMPLES = [
  {
    say: [
      "This account is shared and has no telephone. Its code has four digits and is made from the history of the account, so that nobody has to write it down. The first two digits are the day on which {day}, and the last two are the month in which {month}, each with a zero in front where it is short.",
      "{1} In those days it was there for the night jobs alone, and the people in the office had accounts of their own. That was more work than it was worth, because every change had to be made in several places and somebody always forgot one of them.",
      "{2} Nothing else was changed on that day. The list of those who share the account is kept by operations and is looked through whenever somebody joins or leaves. {3} Two colleagues were there, and both wrote down what they did.",
      "Mail about the account goes to the shared mailbox, where it is read on working days. Questions that come in at night wait until the morning, as nobody is called for them. {4} The notes from then are with the other papers of the team.",
    ],
    facts: [
      { name: "the password was last changed", line: "The password was last changed on {date}, after a colleague had left." },
      { name: "the account was opened", line: "The account was opened on {date}, when the night jobs moved." },
      { name: "the account was reviewed", line: "It was reviewed on {date}, together with all the others." },
      { name: "the account got its present name", line: "It got its present name on {date}, as the old one was too long for the list." },
      { name: "the night jobs got a server of their own", line: "The night jobs got a server of their own on {date}." },
    ],
  },
  {
    say: [
      "Several colleagues share this account, so there is no telephone that a code could go to. {1} The team wanted something that everybody can work out and that nobody has to keep in a drawer.",
      "{2} Before that, the account was looked after by one person, who was also the only one to know why it was there. When that person was away, the work stood still. {3} Since then the history of the account is written down in full, and this page is a part of it.",
      "What came of it is a code of four digits. It begins with the day on which {day}, in two digits. The other two are the number of the month in which {month}. A short number has a zero in front of it. The rest of the history has nothing to do with the code, and is here because it belongs to the account.",
      "{4} It took most of an afternoon, and a few reports came late because of it. The account has been quiet since. It is looked at twice a year, and whatever is found goes into the notes of the team, where the older entries are kept as well.",
    ],
    facts: [
      { name: "the account was handed to operations", line: "The account was handed to operations on {date}." },
      { name: "the first export was made with it", line: "The first export was made with it on {date}, for the yearly accounts." },
      { name: "its rights were cut back", line: "Its rights were cut back on {date}, because it could do more than it had to." },
      { name: "the account was moved to the new server", line: "It was moved to the new server on {date}." },
      { name: "the last audit was finished", line: "The last audit was finished on {date}, and had nothing to say about the account." },
    ],
  },
];

const PUBLIC = new Set(SAMPLES.map(({ say }) => say.join("\n")));

const DAYS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh twenty-eighth".split(" ");
const MONTHS = "January February March April May June July August September October November December".split(" ");
const DATE = "the twenty-first of October";
const LEAST = 200;
const MOST = 300;
export const wordsIn = (said) => (said.match(/[A-Za-z][A-Za-z'-]*/g) || []).length;
const fill = (said, values) => said.replace(/\{(\w+)\}/g, (_, id) => values[id]);

// What is wrong with one way of saying it, or "".
export function wordingFault(one) {
  const isText = (said) => typeof said === "string" && said.length < 1500 && /^[A-Z{a-z][A-Za-z ,.;'{}1-4-]*$/.test(said);
  if (!one || !Array.isArray(one.say) || !Array.isArray(one.facts) || one.say.length > 8 || one.facts.length < 4 || one.facts.length > 8) return "its shape";
  if (!one.say.every(isText) || !one.facts.every((f) => f && isText(f.name) && isText(f.line))) return "a character that has no place in it";
  const said = one.say.join("\n");
  const places = (said.match(/\{[^}]*\}/g) || []).sort().join();
  if (places !== "{1},{2},{3},{4},{day},{month}" || /[{}\d]/.test(said.replace(/\{(?:day|month|[1-4])\}/g, ""))) return "the places for the dates";
  if (one.facts.some((f) => /[{}\d]/.test(f.name) || f.line.split("{date}").length !== 2 || /[{}\d]/.test(f.line.replace("{date}", "")))) return "the date in a line";
  if (new Set(one.facts.map((f) => f.name)).size !== one.facts.length) return "two facts with one name";
  const all = `${said}\n${one.facts.map((f) => `${f.name}\n${f.line}`).join("\n")}`;
  if (/\b(you|your|yours|please|must|should)\b/i.test(all)) return "it speaks to somebody";
  if (/[a-z]\.[a-z]/i.test(all)) return "a host or a file name";
  if (MONTHS.some((month) => month !== "May" ? new RegExp(`\\b${month}\\b`, "i").test(all) : /\bMay\b/.test(all))) return "a date of its own";
  const sizes = (list) => list.map(wordsIn).sort((a, b) => a - b);
  const names = sizes(one.facts.map((f) => f.name));
  const lines = sizes(one.facts.map((f) => f.line.replace("{date}", DATE)));
  const own = wordsIn(said.replace(/\{\w+\}/g, ""));
  const sum = (list) => list.reduce((a, b) => a + b, own);
  return sum([...names.slice(0, 2), ...lines.slice(0, 4)]) < LEAST || sum([...names.slice(-2), ...lines.slice(-4)]) > MOST ? "its length" : "";
}
const checked = new WeakMap();
// The ways a company has of saying it. One with a fault in any of its own has the samples.
export function wordingsOf(story) {
  const own = story && story.clues && story.clues.code;
  if (!Array.isArray(own) || !own.length) return SAMPLES;
  if (!checked.has(own)) {
    const fault = own.length > 40 ? "too many of them" : own.map(wordingFault).find(Boolean);
    if (fault) console.log("labyrinth", `the company's own clues cannot be used: ${fault}`);
    checked.set(own, fault ? SAMPLES : own);
  }
  return checked.get(own);
}

// ---- one of them --------------------------------------------------------------------

// { paragraphs, answer, words, sample } for a network in a week. sample: whether the sentences
// are the public ones. `around` is the page it stands on:
// the answer must not be found there by accident, or another one is drawn.
export function clueFor(secret, host, tag, week, { story = null, around = "" } = {}) {
  const b = mac(secret, `code|${host}|${week}|${tag}`);
  const n = numbers(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
  const { say, facts } = n.one(wordingsOf(story));
  const lines = n.some(facts, 4);
  const [first, second] = n.some([0, 1, 2, 3], 2);
  const two = (i) => String(i + 1).padStart(2, "0");
  let days, months, answer;
  do {
    days = n.some([...DAYS.keys()], 4);
    months = n.some([...MONTHS.keys()], 4);
    answer = two(days[first]) + two(months[second]);
  } while (around.includes(answer));
  const dated = lines.map((f, i) => f.line.replace("{date}", `the ${DAYS[days[i]]} of ${MONTHS[months[i]]}`));
  const paragraphs = say.map((one) => fill(one, { day: lines[first].name, month: lines[second].name, 1: dated[0], 2: dated[1], 3: dated[2], 4: dated[3] }));
  return { paragraphs, answer, words: wordsIn(paragraphs.join(" ")), sample: PUBLIC.has(say.join("\n")) };
}

// What was typed: its four digits, or "" for anything else (a backup code, or nothing).
export const fourDigits = (typed) => (/^\s*(\d\d)[ ./-]?(\d\d)\s*$/.exec(String(typed || "")) || []).slice(1).join("");

// ---- what came of it ----------------------------------------------------------------

// People read 238 words a minute. The limit is a quarter of the time that takes, for
// reading, working it out and typing.
export const readingTime = (words) => Math.round((words * 60) / 238);
export const limitFor = (words) => Math.floor((words * 60) / 238 / 4);
// In the words of the record. The dashboard reads them (clueIn), so they stay as they are.
//   row: { seen, words, right, took } as noteClue() gives it, or null where nothing is known
export const CLUE_SHOWN = "clue 1 shown";
export function clueSaid(right, row, sample = false) {
  if (!right) return "clue 1 wrong";
  if (row && !row.right) return "clue 1 right after a wrong one";
  if (!row || !row.seen) return "clue 1 right, no clock";
  const limit = limitFor(row.words);
  return `clue 1 right ${sample ? "on a sample" : row.took <= limit * 1000 ? "in time" : "late"}, ${Math.max(1, Math.min(99999, Math.ceil(row.took / 1000)))} s of ${limit}`;
}
// { how, seconds, limit, sample } of a recorded action, or null. how: "shown", "wrong", "guessed",
// "open" (right, but not in time, without a clock or on a public sample) or "fast".
export function clueIn(action) {
  const [, said] = /(?:^|, )clue 1 (shown|wrong|right after a wrong one|right, no clock|right (?:in time|late|on a sample), \d+ s of \d+)(?:,|$)/.exec(String(action || "")) || [];
  if (!said) return null;
  const [, seconds, limit] = /(\d+) s of (\d+)/.exec(said) || [];
  const how = { shown: "shown", wrong: "wrong", "right after a wrong one": "guessed" }[said] || (said.startsWith("right in time") ? "fast" : "open");
  return { how, seconds: Number(seconds) || 0, limit: Number(limit) || 0, sample: said.startsWith("right on a sample") };
}
