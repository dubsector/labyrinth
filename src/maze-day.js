// What the hourly run does for the maze (maze.js). Once a day it adds up which
// variants held bots longest (variants.js), clears old visitors away, and takes
// over which address belongs to which campaign (gangs.js). And when a company's
// domain turns up on a list of dangerous sites (flags.js), its modules are switched
// off there. Only the owner switches them back on.
import { KEYS, readDoc, readDocForChange, writeDoc } from "./store.js";
import { sumsOf, clearOld, dayOf } from "./memory.js";
import { learnShares } from "./variants.js";
import { MAZE, MODULES, normalizeMaze } from "./maze.js";
import { flagged } from "./flags.js";
import { companyKey } from "./daedalus.js";
import { normalizeGangs } from "./gangs.js";
import { normalizeSites } from "./sites-list.js";

export async function noteMaze(env, { now = Date.now() } = {}) {
  if (!env.LABYRINTH_KV) return "skipped";
  const companies = normalizeSites(await readDoc(env, KEYS.sites)).sites.filter((s) => s.daedalus).map((s) => s.host);
  if (!companies.length) return "no company";
  const seconds = Math.floor(now / 1000);
  const stored = await readDocForChange(env, KEYS.maze);
  const doc = normalizeMaze(stored);
  const notes = [];

  // One that is on a list now and was not before: its modules go off, once. Whoever
  // switches them on again while it is still listed is not overruled.
  const listed = flagged(await readDoc(env, KEYS.flags));
  let changed = false;
  for (const host of companies) {
    if (listed.includes(host) === Boolean(doc.flagged[host])) continue;
    if (listed.includes(host)) {
      await switchOff(env, host);
      doc.flagged[host] = seconds;
      notes.push(`switched off at ${host}, which is on a list of dangerous sites`);
    } else delete doc.flagged[host];
    changed = true;
  }

  if (doc.day !== dayOf(seconds)) {
    doc.day = dayOf(seconds);
    changed = true;
    doc.groups = Object.fromEntries(normalizeGangs(await readDoc(env, KEYS.gangs)).gangs.flatMap((g) => Object.keys(g.members).map((ip) => [ip, g.id])));
    if (env.LABYRINTH_DB) {
      try {
        doc.shares = learnShares(await sumsOf(env, seconds), Object.fromEntries(MAZE.map((id) => [id, MODULES[id].variants])));
        await clearOld(env, seconds);
        notes.push(`${Object.values(doc.shares).reduce((n, kinds) => n + Object.keys(kinds).length, 0)} kinds of bot learned`);
      } catch (err) {
        notes.push(`nothing learned: ${String(err && err.message).slice(0, 80)}`);
      }
    }
  }
  if (changed) await writeDoc(env, KEYS.maze, doc);
  return notes.join(", ") || "nothing new";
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
