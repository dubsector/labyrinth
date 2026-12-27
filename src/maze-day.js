// What the hourly run does for the maze (maze.js). Once a day it clears old visitors
// away. When a company's domain turns up on a list of dangerous sites (flags.js), its
// modules are switched off there, and only the owner switches them back on. In every hour
// that has nothing of that, it does the next step of the experiments (trial-day.js).
import { KEYS, readDoc, readDocForChange, writeDoc } from "./store.js";
import { clearOld, dayOf } from "./memory.js";
import { MAZE, normalizeMaze } from "./maze.js";
import { changeMaze, pressedLately } from "./trial-tables.js";
import { flagged } from "./flags.js";
import { companyKey } from "./daedalus.js";
import { normalizeSites } from "./sites-list.js";

// step: writes down how a piece went (watched in runs.js). It is only given where this run has nothing
// else to do. An installation that still calls once an hour does everything in one run, which leaves no
// room for the experiments.
export async function noteMaze(env, { now = Date.now(), step = null } = {}) {
  if (!env.LABYRINTH_KV) return "skipped";
  const companies = normalizeSites(await readDocForChange(env, KEYS.sites)).sites.filter((s) => s.daedalus).map((s) => s.host);
  const done = companies.length ? await daily(env, companies, now) : "no company";
  if (!step) return done || "nothing new";
  // It has a line of its own under Health, so one that fails does not make this one fail too.
  const said = await step("experiments", async () => (done && companies.length ? "not now" : (await import("./trial-day.js")).noteTrials(env, { now }))).catch((err) => void console.log("labyrinth", "experiments failed:", String(err && err.message)));
  return done || (said && !["nothing new", "skipped"].includes(said) ? `experiments: ${said}` : "nothing new");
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
