// What the hourly run does for the maze (maze.js). Once a day it clears old visitors
// away. When a company's domain turns up on a list of dangerous sites (flags.js), its
// modules are switched off there, and only the owner switches them back on. In every hour
// that has nothing of that, it does the next step of the experiments (trial-day.js), and where none is
// due the next one for the lines that Claude writes, or the weekly note (text-day.js).
import { KEYS, readDoc, readDocForChange, writeDoc } from "./store.js";
import { clearOld, dayOf } from "./memory.js";
import { MAZE, normalizeMaze } from "./maze.js";
import { changeMaze, pressedLately } from "./trial-tables.js";
import { flagged } from "./flags.js";
import { companyKey } from "./daedalus.js";
import { normalizeSites } from "./sites-list.js";
import { judge } from "./runs.js";

// step: writes down how a piece went (watched in runs.js). It is only given where this run has nothing
// else to do. An installation that still calls once an hour does everything in one run, which leaves no
// room for the experiments.
export async function noteMaze(env, { now = Date.now(), step = null } = {}) {
  if (!env.LABYRINTH_KV) return "skipped";
  const sites = normalizeSites(await readDocForChange(env, KEYS.sites));
  const companies = sites.sites.filter((s) => s.daedalus).map((s) => s.host);
  const done = companies.length ? await daily(env, companies, now) : "no company";
  if (!step) return done || "nothing new";
  // It has a line of its own under Health, so one that fails does not make this one fail too.
  const said = await step("experiments", async () => (done && companies.length ? "not now" : (await import("./trial-day.js")).noteTrials(env, { now }))).catch((err) => void console.log("labyrinth", "experiments failed:", String(err && err.message)));
  // The lines that Claude writes wait until the experiments have done all of the day, and the weekly note until the lines have. Each
  // may ask Claude, and a run has time for one of them only. One that has to wait says so all the same: Health takes a piece that is
  // silent for over two hours for one that does not run any more.
  const wait = async (...names) => {
    for (const name of names) await step(name, async () => "not now");
  };
  if (companies.length && (done || said !== "nothing new")) {
    await wait("new versions", "weekly note");
    return done || (said && said !== "skipped" ? `experiments: ${said}` : "nothing new");
  }
  const { isIdle, noteTexts, noteWeek } = await import("./text-day.js");
  for (const [name, work] of [["new versions", noteTexts], ["weekly note", noteWeek]]) {
    const did = await step(name, async () => (companies.length ? work(env, { now, sites }) : "no company")).catch((err) => `failed: ${String(err && err.message).slice(0, 80)}`);
    if (isIdle(did)) continue;
    if (work === noteTexts) await wait("weekly note");
    // What went wrong there is no fault of this one, whose own line would say so for a day.
    return judge(did) === "bad" ? `${name} went wrong, as its own line says` : `${name}: ${did}`;
  }
  return done || "nothing new";
}

// What was done, or "" where nothing was due.
async function daily(env, companies, now) {
  const seconds = Math.floor(now / 1000);
  // The plan can be large, and nothing here looks at it.
  const doc = normalizeMaze({ ...(await readDocForChange(env, KEYS.maze)), trials: null });
  const notes = [];

  // One that is on a list now and was not before: its modules go off, once. Whoever
  // switches them on again while it is still listed is not overruled.
  const listed = flagged(await readDoc(env, KEYS.flags));
  const moved = companies.filter((host) => listed.includes(host) !== Boolean(doc.flagged[host]));
  const isNew = doc.day !== dayOf(seconds);
  // An owner may just have pressed something that the store does not show yet.
  if ((moved.length || isNew) && env.LABYRINTH_DB && (await pressedLately(env, seconds).catch(() => false))) return "not now";
  for (const host of moved.filter((one) => listed.includes(one))) {
    await switchOff(env, host);
    notes.push(`switched off at ${host}, which is on a list of dangerous sites`);
  }
  if (isNew && env.LABYRINTH_DB) {
    try {
      await clearOld(env, seconds);
      notes.push("old visitors cleared away");
    } catch (err) {
      notes.push(`old visitors are still there: ${String(err && err.message).slice(0, 80)}`);
    }
  }
  if (!moved.length && !isNew) return "";
  await changeMaze(env, (one) => {
    for (const host of moved) {
      if (listed.includes(host)) one.flagged[host] = seconds;
      else delete one.flagged[host];
    }
    if (isNew) one.day = dayOf(seconds);
  });
  return notes.join(", ") || "looked through once a day";
}

// In the company as it is served, and in what the owner's page shows of it.
async function switchOff(env, host) {
  const off = (had) => [...new Set([...(Array.isArray(had) ? had : []), ...MAZE])];
  const company = await readDocForChange(env, companyKey(host));
  if (company && company.story) await writeDoc(env, companyKey(host), { ...company, story: { ...company.story, off: off(company.story.off) } });
  const drafts = await readDocForChange(env, KEYS.companies);
  const draft = drafts && drafts.companies && drafts.companies[host];
  if (draft) await writeDoc(env, KEYS.companies, { ...drafts, companies: { ...drafts.companies, [host]: { ...draft, off: off(draft.off) } } });
}
