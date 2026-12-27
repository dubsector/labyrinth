#!/usr/bin/env node
// A dashboard of your own from one command:
//
//     npx github:dubsector/labyrinth
//
// It makes a folder with the settings (labyrinth-dashboard/, the same ones the
// "Deploy to Cloudflare" button copies), signs in to Cloudflare through Wrangler, and
// deploys. Run again beside or in that folder, it moves it to the release it came with.
//
// No key goes through this program: Wrangler asks for the one there is, and the secret
// that signs the login is made here and handed straight to Cloudflare.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const NAME = "labyrinth-dashboard";
const TEMPLATE = fileURLToPath(new URL(`../${NAME}/`, import.meta.url));
const WIKI = "https://github.com/dubsector/labyrinth/wiki/The-dashboard";
const keyPage = (account) => `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent('[{"key":"account_analytics","type":"read"}]')}&accountId=${account}&zoneId=all&name=Labyrinth`;
const RELEASE = /dashboard-v\d+\.\d+\.\d+(?=\.tar\.gz")/;
const IGNORED = "node_modules/\n.wrangler/\n.dev.vars*\n!.dev.vars.example\n.env*\npackage-lock.json\n";
export class Stop extends Error {}

// Runs a program in the folder. quiet: gives back what it said, and sends nothing to
// the screen. input: what it reads instead of the keyboard.
function runIn(folder, command, args, { quiet = false, input, env = {} } = {}) {
  const npm = command === "npm";
  const done = spawnSync(npm ? ["npm", ...args].join(" ") : process.execPath, npm ? [] : [join(folder, "node_modules", "wrangler", "bin", "wrangler.js"), ...args], {
    cwd: folder,
    // npm is a script on Windows, which only a shell can start. Its words are all from here.
    shell: npm,
    env: { ...process.env, ...env },
    encoding: "utf8",
    input,
    stdio: quiet ? "pipe" : [input === undefined ? "inherit" : "pipe", "inherit", "inherit"],
  });
  return { ok: done.status === 0, out: String(done.stdout || "") };
}

export async function setup({ ask, say, run = runIn, cwd = process.cwd(), template = TEMPLATE }) {
  const here = existsSync(join(cwd, "wrangler.jsonc")) && existsSync(join(cwd, "package.json")) && readFileSync(join(cwd, "package.json"), "utf8").includes(`"name": "${NAME}"`);
  const folder = here ? cwd : resolve(cwd, NAME);
  const had = existsSync(folder);
  if (had && !existsSync(join(folder, "wrangler.jsonc"))) throw new Stop(`There is a folder ${NAME} here that is something else. Run this from another place.`);
  if (had) {
    const release = RELEASE.exec(readFileSync(join(template, "package.json"), "utf8"))[0];
    const path = join(folder, "package.json");
    const mine = readFileSync(path, "utf8");
    if (!RELEASE.test(mine)) throw new Stop("The package.json in that folder does not name a Labyrinth release.");
    writeFileSync(path, mine.replace(RELEASE, release));
    say(`Moving your dashboard to ${release}.`);
  } else {
    cpSync(template, folder, { recursive: true });
    if (!existsSync(join(folder, ".gitignore"))) writeFileSync(join(folder, ".gitignore"), IGNORED);
    say(`Made the folder ${NAME}, with the settings.`);
  }

  say("Fetching what it needs. This takes a minute.");
  if (!run(folder, "npm", ["install", "--no-audit", "--no-fund"]).ok) throw new Stop("npm could not install it. What it said is above.");

  let env = {};
  const wrangler = (args, options = {}) => run(folder, "wrangler", args, { ...options, env: { ...env, ...options.env } });
  const who = () => {
    try {
      return JSON.parse(wrangler(["whoami", "--json"], { quiet: true }).out);
    } catch {
      return null;
    }
  };
  let me = who();
  if (!me || !me.loggedIn) {
    say("Sign in to Cloudflare in the browser that opens now.");
    wrangler(["login"]);
    me = who();
  }
  const accounts = (me && me.loggedIn && me.accounts) || [];
  if (!accounts.length) throw new Stop("Not signed in to Cloudflare. Run this again when you are ready.");
  let account = accounts[0];
  if (accounts.length > 1) {
    accounts.forEach((a, i) => say(`  ${i + 1}. ${a.name}`));
    account = accounts[Number(await ask("Which account? Its number: ")) - 1];
    if (!account) throw new Stop("That is not one of them.");
  }
  env = { CLOUDFLARE_ACCOUNT_ID: account.id };

  const settings = join(folder, "wrangler.jsonc");
  // Left as a comment until the first deploy has told the address.
  const waiting = /\/\/ ("LABYRINTH_DASHBOARD_HOST": )"[^"]*"/;
  // Another one of that name on the account must not be written over.
  if (waiting.test(readFileSync(settings, "utf8")) && wrangler(["deployments", "list", "--name", NAME], { quiet: true }).ok) {
    const sure = await ask(`Your account has a Worker named ${NAME} already. Replace it with this one? Type yes: `);
    if (sure.trim().toLowerCase() !== "yes") {
      if (!had) rmSync(folder, { recursive: true, force: true });
      throw new Stop("Nothing was changed.");
    }
  }

  const deploy = () => {
    const place = mkdtempSync(join(tmpdir(), "labyrinth-"));
    try {
      const file = join(place, "out.ndjson");
      if (!wrangler(["deploy"], { env: { WRANGLER_OUTPUT_FILE_PATH: file } }).ok) throw new Stop(`Cloudflare did not take it. What it said is above. If it asks for Analytics Engine, turn that on once in the Cloudflare dashboard, then run this again.`);
      const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
      const targets = lines.filter((l) => l.type === "deploy").flatMap((l) => l.targets || []);
      return targets.map((t) => /^(?:https:\/\/)?([a-z0-9.-]+\.workers\.dev)\b/.exec(t)).filter(Boolean).map((m) => m[1])[0] || "";
    } finally {
      rmSync(place, { recursive: true, force: true });
    }
  };
  const host = deploy();
  // The Maze only works in front of a site once the dashboard knows its own address.
  const text = readFileSync(settings, "utf8");
  if (host && waiting.test(text)) {
    writeFileSync(settings, text.replace(waiting, `$1"${host}"`));
    deploy();
  }

  const listed = wrangler(["secret", "list", "--format", "json"], { quiet: true });
  let there;
  try {
    there = new Set(JSON.parse(listed.out).map((s) => s.name));
  } catch {
    throw new Stop("It is deployed, but its secrets could not be read. Run this again to go on.");
  }
  const secrets = {};
  if (!there.has("LABYRINTH_COOKIE_SECRET")) secrets.LABYRINTH_COOKIE_SECRET = randomBytes(32).toString("hex");
  if (!there.has("CF_ACCOUNT_ID")) secrets.CF_ACCOUNT_ID = account.id;
  if (!there.has("LABYRINTH_ALLOWED_EMAILS")) {
    let email = "";
    while (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) email = (await ask("Your e-mail address, the only one that may sign in: ")).trim();
    secrets.LABYRINTH_ALLOWED_EMAILS = email;
  }
  if (Object.keys(secrets).length && !wrangler(["secret", "bulk"], { input: JSON.stringify(secrets) }).ok) throw new Stop("It is deployed, but its secrets could not be saved. Run this again to go on.");

  if (!there.has("LABYRINTH_AE_TOKEN")) {
    say("\nThe dashboard needs a key to read what was recorded. This page makes one, with the one permission filled in:");
    say(`  ${keyPage(account.id)}`);
    if ((await ask("Press Enter when you have copied it, or type skip: ")).trim().toLowerCase() !== "skip") wrangler(["secret", "put", "LABYRINTH_AE_TOKEN"]);
  }
  const login = there.has("OIDC_CLIENT_ID") || there.has("LABYRINTH_ACCESS_AUD");
  if (!login) {
    say("\nLast, the login. Until it is there the dashboard shows nothing to anybody. The steps, about five minutes:");
    say(`  ${WIKI}#the-login`);
    if (host) say(`  The address to give Cloudflare Access: ${host}/callback`);
    const team = (await ask("Your Access team name, or Enter to do this later: ")).trim();
    const tag = team ? (await ask("The application's AUD tag: ")).trim() : "";
    if (team && /^[0-9a-f]{64}$/i.test(tag)) wrangler(["secret", "bulk"], { input: JSON.stringify({ LABYRINTH_ACCESS_TEAM: team, LABYRINTH_ACCESS_AUD: tag }) });
    else if (team) say("That is not an AUD tag: it has 64 letters and digits. Run this again when you have it.");
  }
  say(`\nDone.${host ? ` Your dashboard: https://${host}` : ""}`);
  say("To put it in front of a site: in Cloudflare, open the site, then Workers Routes, then Add route, and choose Fail open.");
  return { host, folder };
}

const started = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (started()) {
  const keys = createInterface({ input: process.stdin, output: process.stdout });
  // Let go of the keyboard between questions: the programs started here read it too.
  keys.pause();
  const ask = async (question) => {
    keys.resume();
    const said = await keys.question(question);
    keys.pause();
    return said;
  };
  try {
    await setup({ ask, say: (line) => console.log(line) });
  } catch (err) {
    console.error(err instanceof Stop ? `\n${err.message}` : err);
    process.exitCode = 1;
  } finally {
    keys.close();
  }
}
