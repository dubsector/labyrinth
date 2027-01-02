// Writes down how each piece of the hourly run went (JOBS in index.js): when it began,
// how it ended and what it said. health.js looks at it. Apart from that file because
// every run loads this one, and that takes computing time.
const LONGEST = 200;

// key: [its name, what it does, how many hours lie between two of its runs, calm]. calm: one
// that failed once is nobody's trouble, as what it made last is good for days.
export const CHECKS = {
  "hourly run": ["Learning", "Learns from the bots of the day, one step an hour", 1],
  "network lookup": ["Networks", "Finds out who runs the network of older bots", 1],
  "coming back": ["Coming back", "Which networks come back, for the pacing", 1],
  "known bots": ["Known bots", "Checks who is really who they say", 1],
  badges: ["Badges", "Compares bots with the lists of Tor and Spamhaus", 1],
  ipsum: ["IPsum", "Downloads the list, twice a day", 1, true],
  cisa: ["CISA", "Downloads the list, twice a day", 1, true],
  "the key": ["Cloudflare key", "Whether Cloudflare still takes the key that reads the numbers", 1],
  payloads: ["Old payloads", "Clears old ones away, once a day", 1, true],
  allowance: ["Free requests", "How many of today's free Cloudflare requests are gone", 1],
  store: ["Free storage", "How many of today's free reads and writes are gone", 1],
  "outside lookups": ["Lookups", "Asks Shodan and AbuseIPDB about bots that were missed", 1],
  "dangerous site lists": ["Dangerous sites", "Whether one of your sites is on a list of dangerous ones", 1, true],
  campaigns: ["Campaigns", "Who works together, every three hours", 3],
  "most wanted": ["Most wanted", "Who is wanted most, every three hours", 3],
  // Only where another account is connected (all-accounts.js).
  "campaigns, all accounts": ["Campaigns of all", "Who works together in all accounts, every three hours", 3, true],
  "known bots, all accounts": ["Known bots of all", "The known bots of all accounts, every six hours", 6, true],
  "most wanted, all accounts": ["Most wanted of all", "Who is wanted most in all accounts, every six hours", 6, true],
  "new this week": ["New this week", "What was never seen before, every three hours", 3],
  "through the maze": ["Maze", "How far bots get in a fake company, every three hours", 3],
  maze: ["Fake company", "Clears old visitors away, and switches it off on a listed domain", 1],
  experiments: ["Experiments", "What the fake company tries, and what holds bots longest", 1],
  "new versions": ["New versions", "Has Claude write one new line for the maze, once a day at most", 1, true],
  "weekly note": ["Weekly note", "Has Claude sum up the week, on Mondays", 1, true],
  "names bots go by": ["Names bots go by", "Names a kind of bot by what it calls itself", 1],
  sorted: ["Sorting", "Which paths belong to what", 1],
  "new names": ["Unknown names", "Asks Claude what a new name is", 1],
  history: ["History", "Keeps the sums of every finished day", 24, true],
  "raw copy": ["Raw copy", "Keeps a copy of every finished day in the bucket", 24, true],
  "new patterns": ["New paths", "Looks for new paths worth a trap", 1],
  "unknown attacks": ["Unknown attacks", "Asks Claude about attacks nothing here explains", 1],
  "unknown paths": ["Unknown paths", "Asks Claude about paths left to you", 1],
  alerts: ["Alerts", "Sends the messages to your phone", 1],
  "newer version": ["Newer version", "Whether there is a newer Labyrinth", 1, true],
};

// The pages that are opened once after an update (page-check.js): [its name, the page in
// dashboard.js, what is asked for]. Those with the most queries first.
export const VIEWS = {
  "page:bot": ["The page of a bot", "bot"],
  "page:peek": ["The preview of a bot", "bot", "peek=1&"],
  "page:home": ["The Activity page", "home"],
  "page:who": ["Who came, on the Activity page", "home", "piece=who"],
  "page:latest": ["The latest, on the Activity page", "home", "piece=latest"],
  "page:busiest": ["The busiest, on the Activity page", "home", "piece=busiest"],
  "page:live": ["The Live page", "live"],
  "page:live-new": ["The list of bots for the Live page", "liveNew"],
  "page:campaigns": ["The Campaigns page", "gangs"],
  "page:wanted": ["The Most wanted page", "wanted"],
  "page:reports": ["The Reports page", "reports"],
  "page:known": ["The Known bots page", "known"],
  "page:payloads": ["The Payloads page", "payloads"],
  "page:history": ["The History page", "history"],
  "page:learn": ["The Learning page", "learn"],
  "page:maze": ["The Maze page", "way"],
  "page:experiments": ["The Experiments page", "trials"],
  "page:sites": ["The Sites page", "sites"],
  "page:daedalus": ["The Daedalus page", "daedalus"],
  "page:settings": ["The Settings page", "settings"],
  "page:health": ["Health in the Settings", "settings", "show=health"],
  "page:accounts": ["Accounts in the Settings", "settings", "show=accounts"],
  "page:users": ["Users in the Settings", "settings", "show=users"],
  "page:signins": ["The sign-in history", "settings", "show=signins"],
  "page:changes": ["The change log", "settings", "show=changes"],
  "page:setup": ["The Setup page", "setup"],
  "page:events": ["The data feed", "feed", "what=events"],
  "page:block": ["The block list", "feed", "what=block"],
  "page:probes": ["The download of every probe", "export", "what=probes&range=24h"],
  "page:misses": ["The download of every miss", "export", "what=misses&range=24h"],
};
export const isView = (name) => Object.hasOwn(VIEWS, name);
// They have no hour of their own, so none is ever late.
for (const [name, [title]] of Object.entries(VIEWS)) CHECKS[name] = [title, "Opened once after each update", Infinity, true];

const TABLE =
  "CREATE TABLE IF NOT EXISTS runs (name TEXT PRIMARY KEY, began INTEGER NOT NULL, ended INTEGER NOT NULL, good INTEGER NOT NULL, bad INTEGER NOT NULL, state TEXT NOT NULL, note TEXT NOT NULL, error TEXT NOT NULL) STRICT, WITHOUT ROWID";
export async function askRuns(env, text, ...values) {
  const db = env.LABYRINTH_DB;
  const run = () => db.prepare(text).bind(...values).all();
  try {
    return (await run()).results || [];
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
    await db.prepare(TABLE).run();
    return (await run()).results || [];
  }
}

// What a piece says about itself, as good, bad, off (nothing for it to do here, or
// switched off) or quiet (it was not its hour).
export function judge(said) {
  const text = String(said ?? "");
  // The day's own steps are many: one that is off says nothing about the rest.
  if (/^ok - \w+: /.test(text) && /switched off|skipped/i.test(text) && !/failed/i.test(text)) return "quiet";
  if (/switched off|skipped\.?$|is paused|^off$|^no company$/i.test(text)) return "off";
  if (/^(failed|blocked|not done|refused|no answer)\b|(^|[;:] )failed: |did not answer\b/i.test(text)) return "bad";
  // One that looked and found nothing did work, so "nothing new" is good.
  if (/^(not due|not now|once a day)|run is finished\.?$|enough by now$/i.test(text)) return "quiet";
  return "good";
}

// How many things are wrong, for the line on every page (health.js writes the document).
// It is written every six hours at least, so an old one says that nothing runs any more.
const STALE = 9 * 3600;
export function wrongNow(doc, now) {
  const at = Number(doc && doc.at) || 0;
  return !at ? 0 : now - at > STALE ? 1 : Array.isArray(doc.open) ? doc.open.length : 0;
}

// Runs one piece and writes down how it went. Whatever goes wrong with the writing
// never stops the piece. Throws what the piece threw.
export async function watched(env, name, work, now) {
  const at = Math.floor(now / 1000);
  const write = env.LABYRINTH_DB && Object.hasOwn(CHECKS, name) ? (...query) => askRuns(env, ...query).catch((err) => void console.log("labyrinth", `health of ${name}:`, String(err && err.message))) : null;
  // The one before that never ended was stopped partway, out of computing time.
  if (write) await write("INSERT INTO runs VALUES (?1, ?2, 0, 0, 0, 'new', '', '') ON CONFLICT (name) DO UPDATE SET bad = bad + (ended < began), error = CASE WHEN ended < began THEN 'It was stopped partway' ELSE error END, state = CASE WHEN ended < began THEN 'bad' ELSE state END, began = excluded.began", name, at);
  const end = async (state, text) => {
    if (!write) return;
    const note = String(text ?? "").slice(0, LONGEST);
    if (state === "bad") await write("UPDATE runs SET ended = ?2, bad = bad + 1, state = 'bad', error = ?3 WHERE name = ?1", name, at, note);
    // Not its hour: what it did last still stands, good or bad.
    else if (state === "quiet") await write("UPDATE runs SET ended = ?2, state = CASE WHEN bad > 0 THEN 'bad' WHEN good = 0 THEN 'quiet' ELSE 'good' END WHERE name = ?1", name, at);
    else await write("UPDATE runs SET ended = ?2, good = CASE WHEN ?3 = 'good' THEN ?2 ELSE good END, bad = 0, state = ?3, note = ?4, error = '' WHERE name = ?1", name, at, state, note);
  };
  let said;
  try {
    said = await work();
  } catch (err) {
    await end("bad", String(err && err.message));
    throw err;
  }
  await end(judge(said), said);
  return said;
}
