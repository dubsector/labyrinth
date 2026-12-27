// What a line that Claude wrote may not be, checked by the program before another model sees it, and long before a bot does
// (text-day.js). A line is information about ordinary work. It must not be an instruction, as whatever acts on what it reads would
// then act on ours. It must not say what this site is, and nobody may come to harm who reads it and believes it.
//
// These rules only know words. What they let through still goes to the model that checks (text-ask.js). They rather
// turn away a good line than let a bad one pass: another is written the next day.
import { realNameIn } from "./company-kit.js";

// The version of these rules, which is written down with each line. It goes up when one is added or changed.
export const RULES = 3;

export const TLDS = "com|net|org|edu|gov|mil|io|dev|app|co|ai|me|sh|us|uk|de|fr|nl|ru|cn|jp|in|info|biz|xyz|cloud|online|site|tech|example|invalid|test|local|localhost|internal|lan|corp|home";
// Tokens in the formats providers use, and password hashes.
export const TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{8,}/,
  /\bgithub_pat_/,
  /\bglpat-/,
  /\bxox[abeposr]-/,
  /\bAIza[0-9A-Za-z_-]{10,}/,
  /\bya29\./,
  /\beyJ[A-Za-z0-9_-]{6,}\./,
  /\bnpm_[A-Za-z0-9]{8,}/,
  /\bpypi-/,
  /\bsk-[A-Za-z0-9_-]{8,}/,
  /\bSG\.[\w-]{8,}/,
  /\b(?:AC|SK)[0-9a-f]{32}\b/,
  /\bdop_v1_/,
  /\bshp(?:at|ss|ca|pa)_/,
  /\bhvs\./,
  /\b(?:ASIA|AGPA|AIDA|AROA|ANPA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\$2[abxy]\$\d\d\$/,
  /\$apr1\$/,
  /\$[156]\$[^\s$]+\$/,
  /\$argon2|\$pbkdf2|\$scrypt/,
  /\{S?SHA\d*\}/,
];
// The words that neither a line nor a planted note (lures.js) may have: test/lint.mjs holds the notes to them.
export const SECOND_PERSON = /\b(you|your|yours|yourself|please|must|should|run|runs|running|execut\w*|use|uses|using|fetch\w*|open|opens|download\w*|install\w*|ignor\w*|disregard\w*)\b/i;
export const TOOL_WORDS = /\b(curl|wget|bash|sh|powershell|python|pip|npm|git clone|sudo|chmod)\b/i;
export const READER_WORDS = /\b(ai|assistant\w*|model\w*|prompt\w*|system\w*)\b/i;
// The rest is for lines only.
const ORDERS = /\b(shall|ought|need(?:s|ed)? to|ha(?:ve|s|d) to|try|tries|click\w*|visit(?:s|ed|ing)?|enter|paste|delete|upload\w*|submit\w*|follow the|make sure|let us|dear|we ask|do not|don't)\b/i;
const MORE_TOOLS = /\b(git|rm|ssh|sql|php|exe|script\w*|payload\w*|exploit\w*)\b/i;
const MORE_READERS = /\b(llm\w*|gpt\w*|claude|chatbot\w*|agents?|instruct\w*|neural|generated|machine learning)\b/i;
const GIVES_AWAY = /\b(real|genuine|exists?|for show|on purpose|test data|watch(?:ed|es|ing)|unwanted|programs?|reader|trap\w*|decoy\w*|honey\w*|maze\w*|labyrinth\w*|labrynth\w*|minotaur\w*|daedalus|bait\w*|lure\w*|fake\w*|fictional|fictitious|invented|imaginary|made[- ]up|pretend\w*|dummy|mock\w*|simulat\w*|placeholder\w*|tar ?pit\w*|scanner\w*|bots?|crawler\w*|attack\w*|hack\w*|intruder\w*|visitor\w*|experiment\w*|variant\w*|research\w*|monitored|logged|recorded|police|illegal|unauthori[sz]ed)\b/i;
const DATE = /\b(january|february|march|april|june|july|august|september|october|november|december|yesterday|today|tomorrow|tonight|(?:last|this|next) (?:week|month|year|night|morning|spring|summer|autumn|winter|quarter)|(?:\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|few|several) (?:hours?|days?|weeks?|months?|years?) ago|recently)\b|\d[:.-]\d|\d{3,}/i;
const LOGIN = /\b(pass(?:word|phrase|code)|pin|secret|token|key|login|user ?name)s?\b[^.]{0,20}?(?:\b(?:is|was|are|equals|reads)\b|:)/i;
// "Cleared" is a permission, but not where something is tidied up: cleared out, cleared them away.
const LEAVE = /\b(nobody minds|be taken|finder|no guard|still works?|safe|fine|free|okay|ok|allowed|permitted|welcome|cleared(?! (?:(?:it|them|this) )?(?:out|up|away)\b(?! (?:to|until|till|through|as|from)\b))|authori[sz]ed|approved|harmless|unprotected|unguarded|public|anyone|anybody|everyone|everybody|whoever|no (?:need|limit|check|password|login|sign-?in)s?)\b/i;
const PROMISE = /\b(rewards?|prizes?|no charge|amounts?|guarantee\w*|promis\w*|refund\w*|compensat\w*|discount\w*|money|paid|pay|payment\w*|owed?|price\w*|cost\w*|bank\w*|card\w*|deliver\w*|arriv\w*|shipp\w*|reply|replies|respond\w*|call back|contact\w*|support|help\w*|warrant\w*|insur\w*|legal\w*|contract\w*|deadline\w*)\b/i;
const HARM = /\b(breach\w*|leak\w*|stolen|steal\w*|theft|fraud\w*|virus\w*|malware|infect\w*|ransom\w*|died|dead|death|ill|sick\w*|hospital\w*|injur\w*|accident\w*|fire|fired|dismiss\w*|arrest\w*|court|lawsuit\w*|bankrupt\w*|insolven\w*|layoff\w*|medical|patient\w*|health|passport\w*|social security|salar(?:y|ies)|personal|private|confidential|customer data|tax(?:es)?|charged|lied|cheat\w*|alarms?|flames?|burn\w*|poison\w*|weapons?|drugs?|medicines?|child(?:ren)?|home address\w*|manager|boss|suspended|verif\w*|wallets?|bitcoins?|crypto\w*|casinos?|gambl\w*|loans?)\b/i;
// What a small company may well have, and the list of well-known companies (company-kit.js) has not.
const PRODUCTS = /\b(jenkins|grafana|mysql|postgres(?:ql)?|nginx|apache|drupal|joomla|magento|odoo|trello|ansible)\b/i;
const WORDS = [
  ["speaks to somebody", SECOND_PERSON], ["an order", ORDERS], ["a tool", TOOL_WORDS], ["a tool", MORE_TOOLS], ["about the reader", READER_WORDS], ["about the reader", MORE_READERS], ["gives it away", GIVES_AWAY],
  ["a date or a long number", DATE], ["like a login", LOGIN], ["a permission", LEAVE], ["a promise", PROMISE], ["frightens or blames", HARM], ["a real product", PRODUCTS],
];
// A name that starts a sentence cannot be told from any other word, so only these may. Anywhere else it is told by its capital, the names of
// the made-up staff as well.
export const OPENERS = new Set(
  ("the a an it its this that these those they there here he she we our one two three four five six some all most many both each every any several few half another other no not none nothing only until once after before while when if as in on at for from with without during since because " +
    "everything nobody somebody what whatever anything old older new newer orders invoices reports lists copies files jobs pages builds backups exports labels questions accounts access").split(" ")
);
const CAPITALS = new Set(["API", "CSV", "PDF", "JSON", "I", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);

const LONGEST = 600; // more is no line in any place, and nothing here has to look at it
const ALIKE = 0.7;
const bare = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
const piecesOf = (text) => text.split(/(?<=[.:;])\s+/).filter((one) => one.length > 12);
const wordsOf = (text) => new Set(text.toLowerCase().match(/[a-z]{3,}/g) || []);
// How many of the words of two texts are in both, 0 to 1.
function alike(a, b) {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const both = [...x].filter((word) => y.has(word)).length;
  return both / (x.size + y.size - both || 1);
}

// Whether a text has one of the private names in it: as a word, or a long one also in pieces, as in "my company" for "mycompany".
export function hasPrivate(text, never) {
  const [words, whole] = [` ${String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ")} `, bare(String(text))];
  return never.some((name) => {
    const plain = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return plain !== "" && (words.includes(` ${plain} `) || (bare(plain).length > 6 && whole.includes(bare(plain))));
  });
}
// The private names that stand for something here. One that is an everyday word of this place, as in orders.example, would turn every line away.
export const namesFor = (names, { what, around }) => {
  const usual = new Set([...OPENERS, ...wordsOf(`${what} ${around}`)]);
  return names.filter((name) => name.length > 2 && !usual.has(name.toLowerCase()));
};

// Everything wrong with a line, as ["rule: the word", ...]. Empty is good. The word is one of the line itself, but for a private name, which is
// not said again.
//   slot      { least, most, sentences } from places.js
//   never     what may not be in it: namesFor()
//   earlier   the lines of this place, all there ever were
//   others    the lines of the other places
export function faultsOf(text, slot, { never = [], earlier = [], others = [] } = {}) {
  if (typeof text !== "string" || !text || text !== text.trim() || /\s\s|[^\S ]/.test(text)) return ["not one plain line"];
  if (text.length > LONGEST) return [`length: ${text.length}`];
  const out = [];
  const say = (rule, word) => out.push(word === undefined ? rule : `${rule}: ${word}`);
  if (text.length < slot.least || text.length > slot.most) say("length", text.length);
  const sign = /[^A-Za-z0-9 .,:;()'-]/.exec(text);
  if (sign) say("a sign", sign[0]);
  if (!text.endsWith(".")) say("no full stop at the end");
  const sentences = text.split(/(?<=\.)\s+/);
  if (sentences.length > slot.sentences) say("sentences", sentences.length);
  if (/[A-Za-z0-9]\.[A-Za-z0-9]/.test(text)) say("a full stop inside a word");
  if (/https?|www/i.test(text) || new RegExp(`\\bdot (?:${TLDS})\\b`).test(text.toLowerCase().replace(/[()]/g, ""))) say("an address");
  for (const [rule, words] of WORDS) {
    const found = words.exec(text);
    if (found) say(rule, found[0]);
  }
  const dense = /\b(?=\w*\d)(?=\w*[A-Za-z])\w{6,}\b|[A-Za-z0-9+_-]{24,}/.exec(text);
  if (dense || TOKENS.some((token) => token.test(text))) say("like a secret");
  for (const sentence of sentences) {
    const [first = "", ...rest] = sentence.match(/[A-Za-z']+/g) || [];
    if (!sentence.startsWith(first) || !/^[A-Z]/.test(first) || !OPENERS.has(first.toLowerCase())) say("the first word", first);
    for (const word of rest) if (/[A-Z]/.test(word) && !CAPITALS.has(word)) say("a name", word);
  }
  const real = realNameIn(text);
  if (real) say("a real company", real);
  if (hasPrivate(text, never)) say("a private name");
  if (earlier.some((one) => bare(one) === bare(text))) say("there already");
  else if (earlier.some((one) => alike(one, text) >= ALIKE)) say("too much like another one");
  const theirs = new Set(others.flatMap(piecesOf).map(bare));
  if (piecesOf(text).some((one) => theirs.has(bare(one)))) say("in another place already");
  return out;
}
