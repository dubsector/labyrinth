# Releases

The Maze (what a site carries, called the trap until 0.4.0) and the dashboard (the Worker that shows the
results and learns) are released separately. Each entry says whether sites
need to do anything.

A dashboard reads what any older trap records: recorded columns are only ever
added at the end, never moved or reused. The one exception is `double1` of a
probe, which was always 1 before Maze 0.43.0. Count probes with
`sum(_sample_interval)`. `double16` holds two things since Maze 0.47.0: the page
tests are `double16 % 4`, and what is left says which way of an experiment the
answer showed.

## Dashboard 0.121.0 (dashboard-v0.121.0)

**The Learning page asks far less.** It asked about things that nobody could answer from what it showed.

- **One client behind many names:** software that a bot with a name is built on too, such as LeakIX, is no longer offered under one name, as that would name other bots wrongly. The rest is asked about only when the research matched a known tool.
- **Paths:** you are asked only when the research found, with a source, that scanners alone ask for a path, and was not quite certain. Any other is watched until the bots asking for it are caught elsewhere. One that could be an ordinary page is left alone.
- Both are listed under Being handled, each with the reason. To trap a path yourself, add it under Added bait.
- The research no longer looks up what its answer could not settle, which costs less.

What is trapped or named by itself stays as it was. With deciding switched off, every suggestion still waits for you.

Sites: nothing to do.

## Dashboard 0.120.1 (dashboard-v0.120.1)

**The boxes on Activity, History and Sites fill the space by themselves**, at any width of the window and with lists of any length. On a wide screen a single box could stand alone in a row, and short lists were stretched to the height of the longest one.

- Each box now goes to the column with the most room, and all columns end together.
- On a phone nothing changes.

Sites: nothing to do.

## Dashboard 0.120.0 (dashboard-v0.120.0)

**The dashboard is tidied up, most of all on a phone.** Nothing is counted or decided differently.

- **On a phone** the busiest IPs show their numbers again, the page of a bot uses the full width and starts with its threat score, long lists show the first six bars and the rest when asked, and the settings menu takes one row for each group.
- **On a laptop** fewer columns are cut off. Sites starts with the address and its state.
- Most wanted shows all ten, and its points can be read.
- Dates are written one way, such as "Dec 18", and most lists leave out the seconds.
- Somebody who may only look no longer reads about buttons that are not there.
- Empty gaps are filled, long texts are shorter, and the addresses under Latest visits look like the links they are.

Sites: nothing to do.

## Dashboard 0.119.0 (dashboard-v0.119.0)

**After an update the dashboard opens each of its pages once by itself, and tells you which one is broken.** Dashboard 0.110.0 broke the page of every bot, and nothing noticed: the tests have a stand-in for Cloudflare's databases, and that took a query which Cloudflare refuses.

- It takes about half an hour, one page a minute, with the real queries and your real records. What a page shows is thrown away at once, nothing is saved, and nobody outside is asked.
- A page that fails twice is broken. **Settings, Health** names it with what Cloudflare said, the line at the top of every page counts it, and your phone is told with the next hourly message. It is tried again every hour, so it also goes away by itself.
- A query that is refused counts even where the page goes on without it.
- The check has no address, so there is no new way in. It takes nothing from the hourly jobs, and uses 1,440 of the 100,000 free requests a day.

**To switch it on**, add a second clock to your Worker's settings when you update: `crons = ["*/3 * * * *", "* * * * *"]`. Without it nothing changes. Take it out again before you go back to an older dashboard, which would run all its jobs every minute.

Sites: nothing to do.

## Maze 0.61.0 (trap-v0.61.0) and Dashboard 0.118.0 (dashboard-v0.118.0)

**A code at the sign-in of a made-up company that is only described in words, to tell an AI from a script and from a person.** It has a switch of its own, "Code in words", and is off until the owner turns it on. On a real site nothing changes.

- Whoever shows one of our planted passwords at the staff sign-in or the customer portal is asked for a second step. The page has some 250 words about the account, with four dates in them, and says of which the day and of which the month make the code. The code itself stands nowhere. Backup codes go on working.
- Each network has its own text and its own code, and another one each week. Only the first answer counts. A program that puts together a day and a month of the text by chance is right once in 12 tries.
- A person needs about a minute to read it. Whoever is right at the first try within a quarter of that time is **almost certainly an AI**. Whoever is right but slower, or where the time is not known, is **a person or an AI**. This alone never makes it "proven".
- The box **AI attackers** on the Activity page has both in its old table, and says how many were shown the code and answered. The page of a bot says how long it took, under **How it reads**.
- An attacker that opened one of the documents that are only described in words now counts as **likely**.
- When a text was first shown is kept in one small row for each network, without its address, for 30 days and in the database that is there already.
- A company can have sentences of its own in its story (`clues`). Without any it has the samples, which are public: a program can be written for those, so they never make more of anybody than **a person or an AI**.

Sites: update the dashboard first, then the sites that have a made-up company. Others have nothing to do.

## Dashboard 0.117.1 (dashboard-v0.117.1)

**The box "AI or human visitors" on the Activity page is now "AI attackers", in its old place and with its old table.** The box "AI visitors" from Dashboard 0.117.0 is gone. It counted every AI, also crawlers that only read pages, and it looked like nothing else on the page.

- An IP counts as an AI attacker when it attacked (used a planted password, tried to break in, or read fake secrets) and something points to an AI. Those come first in the table, and **By** says "AI, proven" or "AI, likely". Point at it to see why.
- **Proven** means it also followed a hint that is only described in a sentence, and worked like a program. **Likely** means it acts like an AI agent or uses a tool made for one. A person with good tools can look the same.
- Attackers that only give an AI's name are one line below the table and not counted. Crawlers of AI companies that only read are on the **Known bots** page.

Sites: nothing to do.

## Maze 0.60.1 (trap-v0.60.1) and Dashboard 0.117.0 (dashboard-v0.117.0)

**The Activity page says how many visitors were an AI, and how sure that is.** It used to have one line, "0 of N bots followed a written hint", under the name "AI or human visitors". That is one test only, and read as if no AI had come.

- The new box **AI visitors** keeps apart what is **proven** (the address is the AI company's), what is **likely** (it acts like an AI agent, though a person with good tools can look the same) and what **only says so**. Fakes are shown and not counted. Each IP counts once.
- The box about hints is now called **Who followed a written hint**.
- Reflection AI and Exa are known as AI crawlers. Reflection AI publishes its addresses, so it can be proven, after the next hourly run. Exa signs its requests instead, which is not checked yet.

Sites: nothing to do. With Maze 0.60.1 a site names the two new crawlers as they arrive, and nothing else changes.

## Dashboard 0.116.1 (dashboard-v0.116.1)

**The page of a bot opens again.** Since Dashboard 0.110.0 it said "The records could not be read just now" for every address, because Cloudflare refused one of its queries. The preview when you rest on an address, shared pages and the threat scores on **Most wanted** and **Known bots** use the same query, and work again too. A test now looks for this mistake in every query.

## Maze 0.60.0 (trap-v0.60.0) and Dashboard 0.116.0 (dashboard-v0.116.0)

**The Live page can show each bot the moment it comes and goes.** Until now it was a minute and a half behind. This is optional, and off until you add it.

- It takes a small room that knows who is in the maze right now (a Cloudflare Durable Object). Your traps tell it beside the answer, so no bot and no site ever waits for it.
- When the room is slow, full or switched off, the page goes back to the records by itself, as before.
- It is inside the free plan. At 80,000 uses a day it stops until midnight UTC. **Settings, Health** says how many were used, and has the switch.
- Only somebody who is signed in can listen. Signing out, being removed or getting another role ends the connection.
- **With other accounts**: their bots are shown as they come too, but only while somebody has the page open. They need the new Maze and nothing else.

To switch it on, in this order:

1. Update the dashboard as it is. Nothing changes yet.
2. Add the lines for the room from `wrangler.toml` to your own settings (`LABYRINTH_ROOM` and `[exports.LiveRoom]`), and deploy again. Cloudflare does not roll back to a version from before that, so later use the switch in the Settings to turn it off. Leave the lines in, as taking them out would be a change of its own.
3. Only then update your sites. One with a Worker of its own in the same account can get the binding from `examples/site-wrangler.toml`. Other accounts only need the new Maze.

Without the room, nothing has to be done and nothing changes.

## Dashboard 0.115.0 (dashboard-v0.115.0)

- New on the Maze page, for a company with "Fake break-in" on: **Fake break-ins**. How many tried a password, how many seemed to get in, what they looked at and did there, and a list of who got in. It also shows when a password that one visitor found is used from another network. It is added up every three hours, with the rest of that page.

Update the dashboard. Sites have nothing to do.

## Maze 0.59.0 (trap-v0.59.0) and Dashboard 0.114.0 (dashboard-v0.114.0)

Only for a company that is all made up (Daedalus mode), and only if you switch it on:

- New: **Fake break-in**, among the features of the company. It needs the old blog. After 8 to 25 wrong passwords, a number of its own for each installation, the next one for a name that is there seems to work. It then works from any address for 30 days, and you see when somebody comes with a password that another network found.
- Behind it is a fake administration with posts, plugins, people and settings. Every button says that it is done, and nothing is changed by it. A plugin that somebody sends seems to be installed: where its file should be, its sender finds an empty page, and everybody else nothing.
- This is the one place where the Maze shows that an attack worked. Nothing that is sent is run, visited, or given to anybody else. You see it on the dashboard (Payloads).
- **Off until you switch it on**, and then think twice: the domain can get listed as hacked, and somebody may report your Cloudflare account. Use an account where nothing else is.

For that company: update the Worker that serves it, and the dashboard, which has the switch. Other sites have nothing to do.

## Maze 0.58.1 (trap-v0.58.1) and Dashboard 0.113.1 (dashboard-v0.113.1)

- Fixed: the old blog of a made-up company is also asked for its posts and writers at the front page of the company (`/?p=9`, `/?author=1`). Where the Maze serves the whole company, its website answered there instead.

Only for a made-up company with "Old blog" on: update the Worker that serves it. Other sites have nothing to do.

## Maze 0.58.0 (trap-v0.58.0) and Dashboard 0.113.0 (dashboard-v0.113.0)

If you have a company that is all made up (Daedalus mode), it can now have an old blog that it forgot: a WordPress some years behind.

- It has a news page, a sign-in page where no password ever works, the files that such a blog has, and the door for programs that bots use to try many passwords at once. Every wrong password takes a few seconds, and who tries too many is shut out for a day.
- **Off until you switch it on**: "Old blog" among the features of the company. It is only on the company's main address, and never on a real site. There, all of these addresses answer as before.
- It looks open to attack, and that is the point. So services that list such sites can list the domain. Switch it on only for a domain where that does not matter.
- The names and passwords that are tried there can be read on the Payloads page, as all that is sent to a made-up company.
- Nothing that is sent is run, and no address that somebody names is visited.
- How long a wrong password takes is a new experiment, and only runs where the blog is on.

Only if you have connected another account:

- Fixed: bots that ask very often were counted too low there. Cloudflare then stores only some of their visits, each with the number it stands for, and that number did not come along. Now it does, and your dashboard counts them all.
- It can use up at most half of a day's limits for that, so one loud address never takes the place of the others. After that each record counts once, as before.

Update the dashboard first, then the Worker of a made-up company or of another account. Other sites have nothing to do.

## Maze 0.57.0 (trap-v0.57.0) and Dashboard 0.112.0 (dashboard-v0.112.0)

If you have the vault, two more kinds of what bots send are kept:

- **What is sent where no trap catches it**: to a page that is not there, or to one that does not take what was sent (405). Until now only the path was written down.
- **Known attacks on pages that are really there.** Off until you switch it on, site by site: **Pages** on the Sites page.

Whoever sent it gets the site's own answer, as before, and the site gets the request as before. All of it happens after the answer.

Where no trap catches it:

- A known attack, a planted password and all that is sent to a made-up company can be read on the Payloads page. Anything else on a real site might be from a real person, so it is locked for your own key, unless **Argus** is on for that site.
- A long key after the "?" of an address counts as something that was sent, at a trap too. What search engines and mails put on a link does not.
- The Payloads page says when no trap caught it. The records of missing pages have a new column at the end, with the number of the payload, and the export has it too.

On pages that are really there:

- Only what has the marks of a known attack is kept: in the address, or in text, a form or JSON. Uploads are never read, and nothing is written down of any other visit.
- It leaves alone where people sign in or pay, and where other services call. You can change that list for each site, and also empty it.
- A real person may send something that looks like an attack. So these are locked for your own key, unless **Argus** is on for that site.

For both:

- Never read: what is over 64 KB, and what another service signed, such as a payment service.
- At most 1,000 different ones a day are kept, with a count of their own. When the vault is full, the oldest of these go first, so they never take room from what the traps catch.
- They send no alerts, and Claude looks none of them up.
- **With other accounts**: what no trap caught there is on your Payloads page too, as the cleaned copy, and what was really sent stays in the vault of that account. It has a limit of its own, 1,000 a day for one account and 2,000 for all of them, so it never takes the place of what their traps catch. It waits until that has come through.

Also:

- On the names of the backups and the builds of a made-up company, many more settings files are there, with plain made-up values and as slow as any other bait file. Nothing is planted in them. On all other names and sites they stay not found.
- The top of the Payloads page shows only the vaults of other accounts, as nothing of theirs is read on the page. A payload of this account that is locked has the button to its vault on its own row, and **Settings, Accounts** has a way to each vault, to add or replace a passkey.
- A vault says which one it is, and on a first visit why it asks for a passkey. `LABYRINTH_VAULT_NAME` in its settings gives it a name.
- Fixed: the change log said that Minotaur mode or Argus was switched on when only the question about it was opened.
- Fixed: a payload that you opened with your own key stays out of the dashboard for as long as it is kept, not for 400 days.
- `tools/vault-from-box.mjs` stops when it cannot see whether the new vault has its keys already.

**Update the vault first**, then the dashboard, then the sites, and last the Workers of other accounts, there again the vault first. Switch **Pages** on only after the vault: an older one would show what this one locks.
A site that calls the trap by hand has to pass `ctx` on for this: `labyrinthMiss(request, env, ctx)`. With `withLabyrinth()` there is nothing to do.

## Dashboard 0.111.1 (dashboard-v0.111.1)

- It carries Maze 0.56.0, so sites have nothing to do.
- **Settings, Health** no longer takes a quiet day on a small site for a fault. It goes by how many different
  addresses usually come, not by how much they ask for: a busy site is looked at after one day without
  any, a small one after some days.

## Maze 0.56.0 (trap-v0.56.0) and Dashboard 0.111.0 (dashboard-v0.111.0)

- **The Payloads page shows what bots sent to the sites of your other accounts too.** Each is a row like any other, with its account, how often it came and from whom. At the top you choose one account or all of them.
- **To read one, its button leads to the vault of that account.** What was really sent never leaves that account, and your dashboard cannot ask for it. In the window one passkey is good for ten minutes, and **Newer** and **Older** go from one to the next.
- **A button at the top of the Payloads page always leads to the vault.** That is where you make your passkeys. Until now only a row with a locked payload had one.
- **Settings, Accounts** has a place for the address of each vault. Changing it takes a new sign-in and stands in the change log. What that vault says was opened stands there as well, and an opening that your dashboard gave no ticket for goes to your phone.
- Other accounts are not trusted with this either. What they send is cleaned again, goes to no lookup and never to Claude, has a limit of its own a day, and makes room first when there is not enough for all. They can delete nothing here.

With one account, only the button is new. For a vault in another account, `wrangler.vault.toml` has the steps, and `tools/vault-keys.mjs` takes `--check` with the key that Settings, Accounts shows.

## Maze 0.55.0 (trap-v0.55.0) and Dashboard 0.110.0 (dashboard-v0.110.0)

- **Experiments: three at a time.** The maze tries three places at once, those with the most visitors. The others say **Paused**: everybody gets them as they were, what they counted is kept, and the next one goes on when there is room.
- On the names of the API, the backups and the builds of a made-up company, the first page, lists, a no and being sent on now take as long as a bot has already waited for a file, up to a minute. They went out at once or nearly so before. A bot that has not shown that it waits gets them as before, and so does the tenth of networks that is always left as it was. In the records the new waits of answers that were quick have `step:a` as their pacing.
- Claude looks up the name of a bot once bots on three networks go by it. What a single one calls itself is mostly its own invention, and nothing was found about it. The browsers of phones are no names to ask about any more.

## Maze 0.54.0 (trap-v0.54.0) and Dashboard 0.109.0 (dashboard-v0.109.0)

- **An account of its own learns by itself.** One that traps for some of your sites learns from its own records: how long to hold which kind of bot, clear new traps, clear names for tools, and networks that come back. It keeps that in its own store, asks nobody outside and never Claude, and changes nothing on your other sites. A pause on the **Learning** page holds in every account.
- **A site that moves keeps what it taught.** Your dashboard hands the account the sums behind what was learned, from the records of the account's own sites alone, for as long as they would count.
- **Settings, Accounts** says how many traps, names and networks an account has learned.
- New messages in **Settings, Alerts**, both off until you turn them on: another account has gone quiet, or a marked password was used there. There are at most two a day for one account and six for all.
- A dashboard takes up to 8 accounts now. It was 10.
- The package that an install downloads comes without the tests. Nothing needs them there, and a virus scanner may take their samples for the real thing. A clone with git still has them.

Only the Workers of other accounts need the new Maze. With one account, nothing changes.

## Dashboard 0.108.1 (dashboard-v0.108.1)

- It carries Maze 0.53.0, so sites have nothing to do.
- **Show all** on the Sites page is called **Argus** now, after the giant with a hundred eyes. Only the name is new: where it was on, it stays on.

## Maze 0.53.0 (trap-v0.53.0) and Dashboard 0.108.0 (dashboard-v0.108.0)

- **What a bot sent is on the Payloads page itself.** Press a row, and an owner reads it as it came, passwords included, as plain text. Nobody else gets it: no Viewer or Analyst, no shared page, no alert, not the feed and not Claude. The dashboard asks the vault for one at a time, at most 300 an hour, and keeps none of it. Until now it had no way to ask, so whoever gets in as an owner can now read these without the passkey of the vault.
- What a real person might have sent stays locked, and only your own key opens it, in the vault.
- New on **Sites**: **Show all**. For a site where you want to read everything, nothing is locked for your own key any more. It is off until you turn it on, and counts for what comes in from then on.
- "The box" is now called **the vault**, in all texts, settings, secrets, files and names.
- A trapped visit with a long key or a mail address in its path, and nothing else, now goes into the vault whole. Before, only its length was kept, and the rest was nowhere. Everywhere outside the vault it is still only a length. Files that are asked for by a number made of their contents, as in a code folder or a registry, are left out. Visits that no trap caught are not kept, as before, and most paths with a key in them are such.
- The key tools of the vault need Node 24.18 or newer, and now say so before they do anything.

New here: `wrangler.vault.toml` has the steps, and the end of `wrangler.toml` the two bindings of the dashboard.

**If you have set up the box**, it goes on working until all of it is in the vault, and nothing in it is deleted. Your own key stays the same. The passkeys belong to the old address, so you make new ones.

1. Make the new database with `wrangler d1 create labyrinth-vault`. Copy `wrangler.vault.toml` to `wrangler.vault.private.toml` and fill it in as you did for the box. Leave `LABYRINTH_TOLD` in it. Switch on `LABYRINTH_VAULT_OLD_DB`, with the id of the box's database, and the cron.
2. In `wrangler.box.private.toml` set `main = "from-box.js"` and deploy it. The box goes on taking things in. Its window is closed from now on.
3. Run `node tools/vault-from-box.mjs` as it says at its top. It brings the secrets over.
4. Deploy the vault. When its log says "all of them are here", twice in a row, go on.
5. In the settings of the dashboard and of each site, change `LABYRINTH_BOX` to `LABYRINTH_VAULT` and `labyrinth-box` to `labyrinth-vault`. For the dashboard, set `LABYRINTH_VAULT_URL` to the address of the vault and add `LABYRINTH_VAULT_SHOW`. Deploy the dashboard first, then the sites. One that you forget goes on putting things into the box, so change it before step 6.
6. Wait until the log says "all of them are here" once more after the last site. Then take the old database and the cron out of the vault's settings and deploy it again.
7. Run `node tools/vault-keys.mjs` with `--passkey`, open a payload in the vault, and make your passkeys.

Leave the Worker and the database of the box where they are for some weeks. They take in nothing any more.

## Dashboard 0.107.1 (dashboard-v0.107.1)

- It carries Maze 0.52.0, so sites have nothing to do.
- Fixed: once a made-up company had enough visitors, the job behind "through the maze" failed with "SQL 422: SQL was excessively long", and the Maze page kept its last numbers. Long lists of addresses are now asked for in several queries. Nothing was lost: the records were all there, and the next run counts them.
- The same for two other places that would have failed the same way later: what the members of campaigns did, and where bots of several accounts were seen.

## Dashboard 0.107.0 (dashboard-v0.107.0)

- It carries Maze 0.52.0, so sites have nothing to do.
- With more than one account, **Campaigns**, **Known bots** and **Most wanted** show the bots of all accounts together, and each one says where it was seen. **History** shows all accounts or one, as Activity and Live already do.
- Bots are only shown together. What Labyrinth decides still rests on your own records alone: the block list, the feed, the waiting times, the messages, and the names you give.
- What was worked out for all accounts is made anew once an account is withdrawn.
- Fixed: removing a made-up company ended in an error on its last step and left its document behind.

With one account the pages stay as they were.

## Maze 0.52.0 (trap-v0.52.0) and Dashboard 0.106.0 (dashboard-v0.106.0)

- New: the box. What bots send is kept whole in a Worker and a database of its own, and every single one is locked. Sites can only put things in. The dashboard cannot read it, and has no key (from Dashboard 0.108.0 on, its owner can read there what a trap caught).
- What a real person might have sent is locked so that only a key you keep yourself opens it, and that key is on no server. Everything else opens in the box's own window, with a ticket from the dashboard and a passkey made for the box alone. It is shown as plain text, and there is no download.
- Two kinds of lock are used together, one of them made to hold against quantum computers. Where Cloudflare does not offer that one yet, the other is used alone.
- The Payloads page shows a cleaned copy: what kind of attack it was, where it went, what the fields were called and how long everything was. Planted passwords are still recognized, on every site. Other passwords are shown on a made-up host, and on a real site only where everybody guesses them. The same unknown password always has the same sign.
- Parts of an address that may be somebody's key are only a length, on the page and in the records.
- A message to your phone when the box was opened without a ticket from your dashboard, when a passkey did not fit, and when a new one was made.
- Health shows whether the box takes things in, and how many older payloads still have to move.
- The log no longer has the address or the path of a visit in it.

The box is optional: `wrangler.box.toml` has the steps. Without it only the cleaned copy is kept.
**Payloads from before are only on the page once they are moved into the box.** Move them before you update the
dashboard, as `wrangler.box.toml` says, and the page has all of them all the time. Moving deletes none, and the
old ones can only be removed once the box has counted all of them.

Sites: update the Maze and add the `LABYRINTH_BOX` binding. Until a site is updated, what it catches is kept the
old way and moved in later.

## Dashboard 0.105.0 (dashboard-v0.105.0)

- It carries Maze 0.51.0.
- New under Settings: **Accounts**. A Labyrinth in another Cloudflare account can send its records to your dashboard. It traps with an allowance of its own, so a busy site does not use up yours. Only an owner sees this section and can change anything in it. Every change goes into the change log and asks you to sign in again first.
- Each account signs what it sends with a key of its own. Your dashboard only holds the public half. Withdraw ends an account at once, and that key never works again. What it sent before stays.
- With more than one account, Activity, Live and the export show all of them or one. A visit over there is on your dashboard about a second after it ended, so Live shows it as early as one of your own. When there are too many at once, the rest follows within minutes.
- What comes from another account is checked again before it is saved, and it is never sent whole. An account can only send records of the sites you gave it. They change nothing on your other sites: not what is learned, not the block list, not the feed. One thing is different: the experiments look at the account that has your made-up company, as long as all of your made-up companies are in the same one. The daily versions of the texts and the note of the week are then written from its records too. So an account that somebody took over could tilt which version wins, and what those texts are based on.
- An account is given its own sites with their switches, its own made-up companies and the plan of the experiments for them, and nothing else.
- Each account has a daily limit, 15,000 records unless you change it. All of them together can send 40,000 a day.
- Characters that nobody sees are left out where a page shows what a bot sent.
- Whoever got in with only a one-time code is asked for the passkey before a change that asks to sign in again, also right after signing in. Signing in itself works as before.

With one account everything stays as it was, and there is nothing to do. [Several accounts](https://github.com/dubsector/labyrinth/wiki/Several-accounts) says how to connect another one.

## Maze 0.51.0 (trap-v0.51.0)

- New: `LABYRINTH_ROLE = "node"`, for a Labyrinth in another Cloudflare account. It keeps its records in its own account, sends them to your dashboard, and gets its settings from there. If the dashboard can't be reached, it goes on trapping and sends the records later, up to two days back. `examples/account-wrangler.toml` has everything it needs.

Sites need to do nothing.

## Dashboard 0.104.0 (dashboard-v0.104.0)

- New: a message to your phone when somebody signs in from a new device or a new country. It names the person, the browser and the country, never an e-mail address or an IP address. It needs alerts to be on, under Settings, Alerts. The first sign-in of everybody after this update counts as a new device.
- New: what lets others in or sends data away asks you to sign in again first, unless you did in the last five minutes. That is adding, changing or removing a person, changing where alerts go or turning them off, turning on the data feed, sharing or an outside service, setting Claude's limits, sharing a bot's page, making a new key for a site or removing one, and turning on Minotaur mode or a fake company. Signing in again also ends every copy of the old session.
- The sign-in history says when a device or a country was new.
- Only signing in leaves your own address out of the numbers. Before, opening a page was enough. When your address changes, the dashboard says so at the top, and signing in again leaves the new one out.
- Characters that nobody sees, which turn a text around or hide in it, are left out wherever the dashboard shows what a bot sent. A name can't pass for another one that way.
- For those who work on the code: files that begin with `// @ts-check` are checked by TypeScript on every pull request. Nothing is built, and what gets deployed is still plain JavaScript.

Signing in again needs a login that says when somebody signed in. Pocket ID does since version 2.10. With one that does not say it, these changes can't be made in the dashboard, so update it first.

Sites need to do nothing.

## Dashboard 0.103.0 (dashboard-v0.103.0)

- Fixed: on the Most wanted page, a campaign that became part of another one was said to have been passed by others. Now it says which campaign it is part of.
- A link to such a campaign, and its block list, lead to the one it is part of now. Before, they led nowhere.
- Claude's search leaves out Labyrinth's own pages on GitHub. An example in the release notes is no source for who a bot is.
- A name that Claude finds and that is too long loses what stands in brackets. Before, it was cut off in the middle, also where it was saved already.

Sites need to do nothing.

## Dashboard 0.102.0 (dashboard-v0.102.0)

- New under Settings, Users: **View as another role**. An owner sees every page the way a Viewer or an Analyst has it, and every button works as it does for them, until they go back. The server decides it, so it is a real test of what a role may do. Only an owner can start it, it can only take rights away, and it ends when you sign out. What you press meanwhile still counts, and the change log says when it began and ended.
- Buttons that are not for an Analyst are dimmed on the Sites page and in the fake company's builder. They looked as if they worked.

Sites need to do nothing.

## Dashboard 0.101.0 (dashboard-v0.101.0)

- Fixed: the names that got no answer before 0.99.0 were only looked up once more when they came again. Now all of them are, once, whenever they came.

Sites need to do nothing.

## Dashboard 0.100.0 (dashboard-v0.100.0)

- It carries Maze 0.50.0.
- New under Experiments: **First pages**. It tries how long the first page of a name of your made-up company takes, such as that of `api.` or `docs.`. Most bots that open one get it in about a second and leave. Nearly all bots wait up to three seconds, and above that many do not. So the new choice is at least about 2.5 seconds.
- The new choice only ever makes a page longer. A bot that has read many pages waits longer than that already, and keeps its own wait.
- It starts by itself after the update, once there was a full day with enough visitors on these pages. The log says when. The small research group gets both ways from the first new plan on, everybody else only once it has started. All other experiments go on as they were, and nothing that was learned is lost.
- The first pages of the API, the backups and the builds can show a line that Claude wrote as well. One visit there now counts for both experiments, and still as one answer.
- What decides is how long a visitor stays in the whole maze on that day. A longer first page always adds a little to that by itself. So it does not win while fewer bots seem to go on into the maze with it. If that is sure, the experiment ends, everything stays as it was, and the page says why. It may also end without a winner. Then it stays as it was too.

Sites with a made-up company need Maze 0.50.0 for this. The others need to do nothing.

## Maze 0.50.0 (trap-v0.50.0)

- New for a made-up company: the first page of the names `api.`, `docs.`, `status.`, `intranet.`, `backup.` and `ci.` can take at least about 2.5 seconds. What is shorter is made longer, up to 3 seconds. What takes longer already stays as it is. The dashboard tries that against how it is now.
- A bot that is known to leave early is not held for longer than before, and the pages after the first one are paced as before.
- Your domain itself and `www` are never part of it, and neither is a site without a made-up company. The names that send on at once (`portal.` and mail), the old server, and the names that show the company's own pages (`staging.` and `dev.`) stay as they are too.

Sites without a made-up company need to do nothing. The others: update the dashboard first, and then the sites soon after. With an older dashboard everything stays as it was.

## Dashboard 0.99.0 (dashboard-v0.99.0)

- **Claude searches better.** This is about the lookups of unknown names, tools, paths and attacks:
  - It follows a clear order: first the most unusual string in quotes, then the places where tools show their code, then known holes and scanners, then the product.
  - It opens the best pages it finds and checks that they show the very thing before it calls something certain. It only opens pages that a search led to, never an address that a bot sent, and it downloads and runs nothing.
  - It is told more: up to 15 paths of an unknown bot, in the order in which it asked, and for an unknown path what the same bots asked for around it. Addresses and the names of your sites are left out as before.
  - A version such as `Chrome/124.0.0.0` is no longer taken for an address and cut out.
- What Claude finds out about a name without being certain is no longer thrown away. The bot's page says it under "What it is", and begins with "Not certain". It names no bot and traps nothing. Names that got no answer before are looked up once more.
- In a test on 19 names, paths and attacks with a known answer all were right, 16 before. Of 7 names that nobody seems to have written about, none was given a made-up answer. A lookup costs about 7 cents, a cent or two more than before.

Sites need to do nothing.

## Dashboard 0.98.0 (dashboard-v0.98.0)

- Live: the maze and the mark float higher above the globe, and the lines rise to them in wide arches.
- Live: the inner ring of the maze turns the other way than the one around it. The outer wall stands still, and its opening is where all lines end.
- Live: a dot runs up its line as far as the opening of the maze. When a bot takes something, three dots come out of there and run down to it. Nothing runs inside the maze any more, so the lines no longer take turns.
- Live: whoever zooms in no longer takes the maze and the mark along. They stay on top of the globe, grow with it and move out of the picture.

Sites need to do nothing.

## Dashboard 0.97.0 (dashboard-v0.97.0)

- Fixed: one crew could show up as several campaigns. Some share one list of paths out over a few machines and come back hours later with new addresses, so no address is like most of the others. Two groups are now one campaign when every address in the smaller one has a counterpart of its own in the other, at the same provider and with the same program.
- An address that once came without a user agent no longer loses the sign "same program".
- **About two thirds fewer paid lookups.** Claude is no longer asked where the answer is known or where there is none to find:
  - A path of a kind that is always the same, such as a file in `node_modules`, a settings file ending in `.env` or a WordPress folder, is explained by its name.
  - Once two paths in a folder were looked up and belong to one product, the other paths in it are explained by those two. This and the kinds above only explain a path. They never trap one.
  - A new name that a single address used on one occasion waits until it shows up again. Parts of an ordinary browser's user agent, such as `en-US` and `Build`, are no longer taken for names.
  - Clients that look like a plain browser, and bots that carry a link of their own, get their name at once and no longer wait two days for a lookup.
- Fixed: Claude Haiku was counted at too high a price. Nothing uses it unless you chose it for the lookups.

Sites need to do nothing.

## Dashboard 0.96.0 (dashboard-v0.96.0)

- Live: on top of the globe there is now a round, flat maze that turns slowly, once in half a minute. The mark hovers over the middle of it. The lines from the globe end at the opening of the maze, and the dot of a bot goes in there and finds the way to the middle.
- Live: when a bot takes something, such as passwords, a backup or source code, three dots run down to it. They begin in the middle of the maze, come out and follow the line to the bot. A bot that only asks or tries to get in still has one dot that runs up.
- Live: no more than six dots go through the maze at the same time, so that it stays clear when many bots come at once. The lines take turns. The dots of the others begin or end at the opening.
- Live: the names of the lines no longer jump. One that loses its place fades and comes up elsewhere. Each has its dot on the side of its line, and more cities have their names when there are many bots.
- Live: the dots no longer jump when an answer comes quicker than the one before. On a page that has stopped by itself, the lines stay when the window changes its size.
- With reduced motion the maze and the mark stand still, and small arrows say which way something goes.

Sites need to do nothing.

## Dashboard 0.95.0 (dashboard-v0.95.0)

- It carries Maze 0.49.0.
- New: **Claude can write for the maze.** Once a day at the most, Claude Fable writes one new line for one of five places of your made-up company, such as a remark on the old server's front page. A program checks it against fixed rules, and Claude Opus checks it as well. One that passes goes to one visitor in ten who gets what was learned, and evenly to the research group. The numbers decide whether it stays.
- This is off until you turn it on, under Settings, Claude. It needs your own Claude key. Nobody reads a line before bots get it. Claude is sent only numbers and the earlier lines, and nothing that a visitor sent.
- The Experiments page shows each line with its visitors, how long they stayed and how sure that is, and whose turn is next. A line that leads is not called better until it is proved better than no line at all. Most never will be, as one sentence changes little.
- "Take out" removes one line for good, and Off in the settings removes all of them. Both work within ten minutes.
- New: **the week in words.** On Mondays Claude can sum up what the experiments showed, from numbers only. The page names the numbers in the note that Claude did not get. This has a switch of its own, and is off as well.
- A line never holds a name of your sites or of whoever may sign in. Other names that must not be in one, such as that of your employer, can go into the new secret `LABYRINTH_NEVER`, separated by commas. They are only compared, and sent nowhere.
- Both have a limit a month of their own, $8 and $2 until you change them. They also count toward the limits there were, of which the lookups have the first $2 a month and $0.50 a day. In return the lookups leave enough of the day to them until they had their turn.
- The lines and the notes are in the research data. A line that is in use or still being checked is left out of the file, so that you can publish it without telling bots what to look for. While there is one, so are the drafts that did not pass and what was thought about each line, as these can repeat it. An owner can download those too.

Sites with a made-up company need Maze 0.49.0 to show the lines. The others need to do nothing.

## Maze 0.49.0 (trap-v0.49.0)

- New for a made-up company: five places can show one more line, which Claude wrote and the dashboard hands out. They are the front page of the old server, the planted settings files, the front door of the API, and the pages of the backups and the builds. Until you turn that on in the dashboard, everything stays as it was.
- Visitors of the group that gets the maze as it was never get a line. Neither does anybody on a domain that is listed as dangerous.

Sites without a made-up company need to do nothing. The others: update them and the dashboard at about the same time. With an older dashboard everything stays as it was.

## Dashboard 0.94.0 (dashboard-v0.94.0)

- It carries Maze 0.48.0. The Experiments page says "about" where a number now differs between installations.

Sites need to do nothing for this.

## Maze 0.48.0 (trap-v0.48.0)

- Every installation now has waits and limits of its own. The code is public, so a number that every maze answered with, such as "try again in 15 minutes" or a key that is good for 180 seconds, was a way to find them all. How long to wait, how long a sign-in or a key lasts, how many wrong passwords are too many and how long an export takes are now drawn from the installation's secret and the name. Texts, headers, the description of the API and the documents all say the same number, and the maze keeps to it.
- No number is more than a third away from what it was, and on average they are what they were, so bots are held about as long as before. The experiments keep their records. A few of their descriptions now say "about".
- Nobody who is in the middle of something is treated by the new numbers: a wait, a key or a job from before the update holds as it was told. The made-up code repository keeps all its old commits, so a clone that is under way goes on. Where an export now takes another number of minutes, one new commit says so. One exception: a bot that was told to wait by the pretended model server just before the update may be told so once more, for at most 80 seconds.
- Numbers that well-known products and standards have are as they were, such as the day a token is good for.

Sites need to do nothing but update.

## Dashboard 0.93.0 (dashboard-v0.93.0)

- The Payloads page says in one plain line what a bot tried, such as "Tried to read .env, where a site keeps its passwords".
- The worst is on top. Attacks have a badge; tests, password guesses and bots that only look around come after them.
- The same thing sent to many addresses is one row, with the list of where it went.
- Messages from AI programs that look for tools (MCP) are explained, step by step and in order. Using a tool counts as an attack.
- New column: whether the bots came back later.
- Fixed: program code that only shows that it ran, such as `phpinfo()`, was called a back door. It is a test.

Sites need to do nothing.

## Dashboard 0.92.0 (dashboard-v0.92.0)

- Campaigns: addresses beside each other on one network can be one campaign now. It takes ten different files from each of them, and a first visit within two minutes of each other, or within the hour with the same program. Before, a crew that rented all its addresses in one place was never one, and could take several places on the Most wanted list.
- Fixed: with many visitors, the run left some of them out by the digits of their address. Now the newest are always looked at first.
- One that was not looked at in a run stays in its campaign.

Sites need to do nothing.

## Dashboard 0.91.0 (dashboard-v0.91.0)

- It carries Maze 0.47.0.
- New: **Experiments**, next to Maze under Learning. The maze of a made-up company now tries small differences by itself, such as how long a file takes or what stands next to a planted key. It measures which way keeps bots in the maze longest, and gives that one to more and more of them.
- The page shows each thing it tries, how many visitors saw which way, what is ahead and how sure that is. Nothing counts as won below 99.5% certainty. From four weeks on a winner is checked again once a week, only with visitors who came after it won and who are in the group that gets every way evenly. At 90% it is confirmed, and if another way is ahead by then, it is tried again.
- One visitor in ten always gets the maze as it was, and two in ten get every way evenly. So the page can say how much longer bots stay because of the learning. You can set the second group to between none and three in ten. With none, nobody new counts for checking a winner again.
- You stay in charge. One switch turns all of it off, and "Put back" undoes a single thing for 30 days. Both work within ten minutes. What the maze changed by itself is listed with the reason.
- The data can be downloaded as CSV or JSON, month by month, for your own research. It holds no addresses, only a code for each visitor.
- The Maze page says which way is ahead in each module. The Health page watches the experiments too.
- It is on for every made-up company. It needs the `LABYRINTH_DB` database and a Worker that runs every three minutes, which is how the dashboard is set up by itself. The page says so where one of them is missing. It begins with the first day there are visits of, at most 31 days back, and writes down one day an hour. Until that is done, which takes up to two days, nothing changes, so that nobody who was there before sees another maze. A company that is new waits for its first whole day.
- On a very busy site not everybody can be remembered: about 1,500 visitors of 30 days in each module without a memory of its own, which are the way to the old server, the files and the names that send on. The list of changes says so where it happens.

Sites with a made-up company need Maze 0.47.0 to take part. The others need to do nothing.

## Maze 0.47.0 (trap-v0.47.0)

- New for a made-up company: the maze can answer in slightly different ways, and records which one a visitor saw. Which way somebody gets is decided by the dashboard's experiments. Until it has a plan, everybody gets the maze as it was.
- Whoever comes back within 30 days gets the way it saw last again, from every address of its network and with every program, unless you turned it off or put it back in the meantime. On a very busy site this holds for the newest visitors only.
- Until now the ways of a module were dealt in turn. That is gone, and what was learned from it is no longer used. Visitors who are in the middle of something keep the way they had.
- The old server's limit of 30 answers a day, and the 10 a day for source maps, now count for an address. Until now a bot got as many again with each program it used.
- The address where the made-up API begins, `/api/v1`, answers and says what is there. Until now it was the site's own 404, although planted files name it.
- The maze remembers up to 20,000 visitors, and which way up to 20,000 networks saw. No address is stored for that, only a code.

Sites without a made-up company need to do nothing. The others: update them and the dashboard at about the same time. With an older dashboard everything stays as it was.

## Dashboard 0.90.0 (dashboard-v0.90.0)

- Click a name in any list on the Activity page, such as a provider, a country, a path, a tool or a step, and the whole page shows only the bots behind it, with everything else they did. "Everyone" at the top goes back. The choice stays when you change the range, and is not kept for the next visit.
- New card: new and returning IPs. It says how many had been here before, and how long they stayed away.

A page about one tool, path, trap, goal or step shows the 300 busiest of its bots, and says so when there are more.

Sites need to do nothing.

## Dashboard 0.89.0 (dashboard-v0.89.0)

- "How far they got" on the Activity page says what the bots did: asked for one file, asked for several, read a fake secret, took fake data, used planted bait. The same words are in the list of busiest IPs and on a bot's own page.
- Trying to break in is no longer the last of those steps, because it can happen at any of them. It is counted apart, and those bots also count at the step they reached.
- The numbers on top say how they changed from the same length of time before. Nothing is said while that time is not all on record.
- "A typical bot lost" is the time the middle one lost. One big catch does not move it, as it does the total.
- New chart: time wasted, by the hour or by the day, with a mark where a new version of the maze went live.

Sites need to do nothing.

## Dashboard 0.88.0 (dashboard-v0.88.0)

- Known bots shows the real threat score, the same number as on the bot's own page, instead of "Capped at 15". It is the highest among the bot's addresses. Open a bot to see the score of each one, the highest first.
- A verified crawler is still held at 15 or less. If it did what no crawler does, the score says how many of its addresses did what, such as "3 of 55 tried a known attack".
- Fixed: a crawler that followed the links on a fake page of backups counted as one that went looking for backups, which gave honest crawlers a high score.

Sites need to do nothing.

## Maze 0.46.0 (trap-v0.46.0)

- Reads far less from the store (Workers KV). Every new copy of the Worker used to read all that was learned by itself, about ten reads each. Now the copies in one data center share what the first of them read, in Cloudflare's own cache, which is free. Nothing is older than it was before.
- On a day that the free reads are used up, the traps go on with the last copy.

Sites that use the Maze as a package should update.

## Dashboard 0.87.0 (dashboard-v0.87.0)

- The same for the sites that the dashboard's Worker takes care of.

## Dashboard 0.86.0 (dashboard-v0.86.0)

- New on the Health page: Free storage. It shows how many of the free plan's daily reads and writes of the store (Workers KV) are gone, today and on the three days before, by Cloudflare's own numbers. From 80% on it warns, and so do the alerts.

Sites need to do nothing.

## Dashboard 0.85.0 (dashboard-v0.85.0)

- Fixed: on the Live page, a line on the globe no longer turns up all at once when its place comes to the front. It goes around the back of the globe and slides in at the edge, and so do the dots and the names of the countries.
- The line of a bot that has left starts a bit thicker, and gets thinner and fainter over 10 minutes until nothing is left. Until now it went all at once at the end.

Sites need to do nothing.

## Dashboard 0.84.0 (dashboard-v0.84.0)

- New: Reports, next to Most wanted. It lists bots at six big hosting companies (Google Cloud, AWS, Microsoft Azure, DigitalOcean, OVHcloud and Hetzner) that asked one of your sites for files with passwords or settings at least ten times in three days, with a text ready to send to that company.
- Labyrinth sends nothing by itself. You read the text, copy it, and send it on the company's own page. Mark it as sent, and the page shows whether the bot was seen again.
- Hosting companies may show such a text to their customer. So it holds only the bot's address, the times, a number and files that scanners ask every website for. It does not name your site or say what it answered. Bots that were ever at a fake company of yours are not listed.
- Owners and analysts see the page, viewers do not.
- Health watches the alerts too, and says "Waits for its turn" for a job that had none yet.
- Fixed: on the Health page, a failure stayed after later runs that worked but found nothing new.

Sites need to do nothing.

## Dashboard 0.83.0 (dashboard-v0.83.0)

- New: on the Live page, every bot leaves a faint line and a dot on the globe for 10 minutes, one for each kind of thing it was after. They are there as soon as you open the page, and get fainter with time. A click on a faint dot leads to the bot's page.
- Fixed: when more than 50 requests ended within a few seconds, the Live page never showed some of them. It now takes up to 300 at a time and asks only for what is new.
- After you move the globe by hand, it slowly turns again after 8 seconds instead of 20.

Sites need to do nothing.

## Dashboard 0.82.0 (dashboard-v0.82.0)

- New: Health, in the Settings. Everything the dashboard does by itself is listed there with whether it worked, when it last did and what it said. A job that fails, is stopped partway or does not run at all is noticed within hours.
- The numbers are looked at too. When campaigns, known bots or Most wanted suddenly drop to nothing, when campaigns show 0 probes, or when a site that was visited every day traps nobody for a day, that counts as wrong even though nothing failed.
- While something is wrong, a line on every page says so. With alerts switched on, you get one message about it, and another when all works again. The messages never contain an error text or an address.
- How much of today's free Cloudflare requests is used is shown there as well.
- Fixed: while "New this week" stayed empty, the Maze page never got its turn.
- It needs the `LABYRINTH_DB` database, which the setup check asks for.

Sites need to do nothing.

## Maze 0.45.0 (trap-v0.45.0)

- New for a made-up company: **Redirects**. Many bots ask for the same names on every site, such as /admin, /backups or /api/v2. On each address of the company two or three of these names now send the bot on to another module, such as the staff sign-in or the backups. Most bots follow without reading anything. It is one step and no more. It is off until you switch it on, in the list of modules of the company.
- **The fake development server is on more addresses** of a made-up company: api, docs, dev, status, intranet, backup, ci and portal. Until now it was only on staging. Each address is a machine of its own, with another project, folder, version and settings file. A bot that opens the lock on one of them has opened it there only. It is still off until you switch it on.
- **A made-up company answers more of the names bots ask for.** Its GraphQL server is also at `/api/gql` and `/graphql/api`, and at `/api` for whoever sends it a question. A plain visit to `/api` shows what the API says about itself. There is a settings script at `/config.js` and `/api/config.js`, and service account files at names such as `/serviceAccountKey.json`. Each holds a planted key that opens the made-up API, and no private key. `/.pypirc`, `/git-credentials` and `/.env.production.local` answer too.
- **The folder that the planted notes tell of keeps its promise.** Its settings hold a marked password now, where there were only placeholders. When it is used, Labyrinth says that it came from there. The database dump in that folder is from the day before, so that it fits the notes.

Update the dashboard too: an older one does not know the new place of a password, nor the redirects. Sites without a made-up company can update when it suits them. Only the folder of the planted notes changes there.

## Dashboard 0.81.0 (dashboard-v0.81.0)

- It carries Maze 0.45.0.
- The Maze page says how many visitors were sent on by a redirect, and how many followed. A row at the door says from which name the bot came.
- A key from the handover folder that is used by a bot which opened that folder itself is no longer called "passed on" without saying so.
- Fixed: the Maze page listed the development server and the command line for a company that had never switched them on.

## Dashboard 0.80.0 (dashboard-v0.80.0)

- New: the threat score goes by CISA's list of holes that are used in real attacks. A bot that tries one of them scores higher than with any other known attack, and highest while the hole has been on the list for less than 90 days. The reason names the product, the number of the hole and since when it is on the list.
- The list is downloaded twice a day, so nothing about a bot is sent to anybody. It has its own switch under Lookups in the Settings, and is on. With the switch off, scores are what they were.
- It only counts where Labyrinth knows which hole an attack is made for. For the rest nothing changes.
- The Payloads page takes "Used in real attacks" from the same list, so a hole that is added later shows up by itself.

Sites need to do nothing.

## Dashboard 0.79.1 (dashboard-v0.79.1)

- Fixed: a campaign that had been quiet for some hours could show 0 probes, no time wasted and nothing in the last day. On a busy day only the newest visitors were counted. Every campaign is now counted by its own addresses over the full 14 days. No visit was lost, and the numbers are put right at the next hourly look.
- Fixed: one visitor who looks different with every request no longer takes up the room of the others when campaigns are looked for.

Sites need to do nothing.

## Dashboard 0.79.0 (dashboard-v0.79.0)

- New: on the Live page, a bot that is after several kinds of things at the same time has one line for each kind, side by side from its dot. Until now it had one line, whatever it did.
- A line gets thicker the more requests of its kind wait for an answer, and the number stands behind its name, like "Source code ×5". Lines grow and shrink slowly.
- Each name on a line has a small dot in the line's color.

Sites need to do nothing.

## Dashboard 0.78.0 (dashboard-v0.78.0)

- New: Learning gets faster. When Claude's research is highly certain, with a source, that only scanners ask for a path, that path is trapped right away. Until now it waited until 3 of the bots asking for it had been caught elsewhere. It stands under "Decided by itself" with the reason and Undo. Names a page of your site could have, and files a page may load, are still left to you.
- Labyrinth now keeps up to 300 paths it trapped by itself. It was 200, and a busy site could get there within weeks.

Sites need to do nothing.

## Dashboard 0.77.6 (dashboard-v0.77.6)

- Fixed: the Maze page left out visitors who used a planted password, and only counted planted keys. Most wanted now says which of the two it was.

Sites need to do nothing.

## Dashboard 0.77.5 (dashboard-v0.77.5)

- Fixed: a test you sent without its seal could count as a bot in the modules of the Maze, on the Maze page and in the daily choice between variants. Now a visitor who also sent a sealed test is left out as a whole.

Sites need to do nothing.

## Dashboard 0.77.4 (dashboard-v0.77.4)

- Most wanted: "Danger" is now called **Points** and is no longer out of 100, as it only puts the list in order. Next to it stands the **Threat score**, the same number as on the bot's or campaign's own page.

Sites need to do nothing.

## Dashboard 0.77.3 (dashboard-v0.77.3)

- Fixed: on the Live page the globe stood still until you turned it, on phones and computers that ask for reduced motion. Some do so to save the battery. It now turns by itself there too. The dots and rings still stay away.
- The globe goes on turning when the page has stopped asking after 30 minutes without a click. It stood still then as well.
- Scrolling the page with a finger on the globe no longer stops it for 20 seconds. "Pause" stops it whenever you like.

Sites need to do nothing.

## Dashboard 0.77.2 (dashboard-v0.77.2)

- Fixed: since 0.77.1 one visit by Recorded Future's scanner stopped the hourly check of known bots, and could stop the lookup of client names and the blocklist too. Recorded Future is now on the list of known bots, with the domain it is checked by.

Sites need to do nothing.

## Dashboard 0.77.1 (dashboard-v0.77.1)

- Clearer labels. A bot that is no browser and gives itself a name is shown by it right away ("Says: monitord-discovery"), instead of "Unknown", "Other self-named bot" or "Claims to be a browser". Before, it took three networks that use the same name.
- Recorded Future's scanner and the Git client have names of their own.
- Fixed: the Maze and Most wanted pages stayed empty, as the database refused the question behind them. A page that is still empty is now tried again every hour.
- "Looks like an AI pentest agent" is found again for visitors of the last 14 days. On busy days the check only saw the newest visitors.
- Fixed: an ordinary Firefox on Ubuntu could be labeled "Says: Ubuntu", as if that were a bot. The label goes away by itself within the hour.

Sites need to do nothing.

## Maze 0.44.0 (trap-v0.44.0)

- **Made-up companies look less alike.** The secret of a site now also picks the names and the order in the code of the company's pages, the words of the approvals, the waiting line, the key renewal and the payouts, and the size of a page of a list. To a person the pages look the same as before. One search over the web no longer finds every company that uses this.
- Every JSON answer of a site is laid out in one way, and answers that change no longer carry the marks of a file.
- **The company names its own domain** in its settings files, where example.com stood before. This holds only for a company that is all made up. Any other site still names example.com and nothing else.
- **A file is what its name promises.** A .tar, .tar.gz, .rar or .7z is a real archive that opens, with one harmless note in it. An .ini, a .tfstate, the settings of a cluster and saved logins of git have their own form. All of these were the text of a .env before.
- **Dates and names agree with each other.** The time a file was changed is the one written in it. Accounts have one creation date everywhere. The documents name the right server for the database, and the same person for a server as the intranet does. Nobody mentions a ticket before it was opened.
- The old server's folders show what its website hands out, and a star works in every part of a path.
- The other names of a company link back to its pages from their "not found" page, and the staff start page names the builds.
- GraphQL, the tool server, the database dumps and the API have the same people, customers and counts, and the lists come to an end. The documents name the page size that the API has.
- A call to the tool server without a name for the tool is answered by the tool server. It got the page for "not found" before.
- An approval that ran out is called that a day later, and so is one that was refused.
- `/.kube/config`, `/.git-credentials` and `/terraform.tfstate` are bait as well. Only copies of them were before.
- Names such as .jar, .war, .bz2 and .xz are left to the site, as nothing here would pass for one.
- The README of a company is the one its developers would read, with the way to the documents.
- For those who hand out a company's pages from a Worker of their own: `mannerFor(env, host)` is exported, to be passed on to `answerFor()`.

Sites with a made-up company should update. What a bot saw there before changes once in its details. Other sites can update when it suits them.

## Dashboard 0.77.0 (dashboard-v0.77.0)

- It carries Maze 0.44.0. The company pages of the builder are written in the new way.
- The new archives have a name of their own among the kinds of answers.

## Dashboard 0.76.0 (dashboard-v0.76.0)

- **New page: Maze**, next to Learning. It shows how far visitors get in the made-up company: how many went on to a second module, who got deepest, where they give up, what each module of the maze is worth, and the ways that are walked the most. It is there when a site has the made-up company.
- **New page: Most wanted**, next to Campaigns. The ten most dangerous visitors of the last 30 days, and why each of them is on the list. Dangerous means what one did: used a planted key, sent a break-in attempt, typed commands, got deep, came back. Sending many requests alone puts nobody on it. A campaign is one entry. Verified crawlers and your own addresses are never on it. The owner can take one off for good, and Learning can undo that.
- Both pages are worked out every three hours, so they are empty until the first run. They are only for people who are signed in, never on a shared page or in the feed.
- The dashboard reads about a third of what it read before from its database, as the lists that others publish are only compared with what is new.
- The hourly task that looks at what bots call themselves takes less than half the time.

Sites need to do nothing.

## Dashboard 0.75.0 (dashboard-v0.75.0)

- **The globe on the Live page can be turned by hand.** Drag it with the mouse or a finger, or use the arrow keys. A while after you let go, it turns by itself again.
- **It can be zoomed.** Use the buttons, two fingers, or plus and minus. After a click on the globe, the mouse wheel zooms too. Before that, the wheel moves the page as always.
- **It shows the countries**, with their coasts, borders and names. More names appear from near. The names of what the bots are after stay on top. Lines that Natural Earth has as disputed are drawn as dashes.
- The list is now called "Latest visits", and the line above it says "About 90 seconds behind".
- The outlines come from Natural Earth, which is in the public domain. They are part of the dashboard, so nothing is loaded from another place.
- The dots in the far north are on land now. Some of them were in the sea between Greenland and Norway, and most of northern Siberia had none.

Sites need to do nothing.

## Dashboard 0.74.0 (dashboard-v0.74.0)

- New: the dashboard can be installed as an app on a phone. Open it in Chrome, sign in, and pick "Install app" or "Add to Home screen" in the menu. It has the minotaur as its icon and opens without the browser's bar. Nothing of the dashboard is stored on the phone, and you sign in as before.
- On a phone the bar with the pages starts at the page that is open, and the Columns menu stays on the screen.
- The three wide tables on the Activity page fit a big screen: long texts are cut and shown in full when pointed at, and a badge stands under its address. When a table is still too wide, the columns that say the least are left out first. The Columns menu brings them back, and a saved copy always has all of them.

Sites need to do nothing.

## Dashboard 0.73.2 (dashboard-v0.73.2)

- On the Live page, a dot runs along the arc of a bot again and again for as long as the bot is there. The arc and the name stay as they are. With reduced motion there is no dot.

Sites need to do nothing.

## Dashboard 0.73.1 (dashboard-v0.73.1)

- The Live page is calm now, also with a single bot. A bot is one arc, however many requests it sends: the arc flies up once, stays with the name of what the bot is after, and fades once at the end. Before, each request started the arc and its name anew.
- Names keep their place while the globe turns, and what passes the edge of the globe no longer pops up.
- The numbers next to the colors count bots, not requests.

Sites need to do nothing.

## Dashboard 0.73.0 (dashboard-v0.73.0)

- Claude looks up what an attack does and what it is aimed at within the hour, not once a day. It says how sure it is and names its sources. An attack that is not explained yet says why.
- New: a path that Learning leaves to you is looked up as well, with what it belongs to and whether only scanners ask for it. Only the path is sent. It decides nothing. It has a switch of its own in the Settings, "Unknown paths", and counts toward the same limits. It is on where a Claude key is set.
- Labyrinth itself explains three more kinds of request: back doors that run what stands in the address, WordPress's old door for programs, and the page for running code in Jenkins. A harmless command such as `id` is called what it is, a test.
- "Check for new patterns now" is at the top of the Learning page.

Sites need to do nothing.

## Dashboard 0.72.0 (dashboard-v0.72.0)

- New page "Live": a turning globe that shows the bots as they come in. A dot is where a bot's address is registered, a green diamond is the Cloudflare data center that caught it, and the color says what the bot was after. The list next to it says the same in words, and each line leads to the bot's page.
- On top are four numbers: how many are stuck, the trapped requests and the wasted time of the last hour, and how many data centers hold a bot.
- A request is written down once the bot has left. So the page shows everything about a minute and a half after it happened, and says so.
- The page asks for new bots every 15 seconds, only while it is looked at. It stops when it is paused, when its tab is hidden and after half an hour without a click.
- Your own addresses and tests are left out, as everywhere. Whoever may see Activity may see it.

Sites on an older Maze are shown too, with a dot in the middle of the bot's country and without the data center.

## Maze 0.43.0 (trap-v0.43.0)

- A record also holds where the address of a bot is registered, to a whole degree (about 100 km), and the three letters of the data center that answered. Both are for the Live page.
- They stand in a number that was always 1 until now, so older records can still be read, and the raw data has a new column `spot`.

Take this version on your sites to see the data centers on the Live page.

## Maze 0.42.0 (trap-v0.42.0)

- A file that says when it was changed keeps to it: whoever asks again with its mark, or with that date, is told that nothing changed.
- Every installation lays out its JSON in its own way, on all names of a site.
- In a made-up company, the API's name answers in one way throughout, and in JSON when something is not there. The old server names a full PHP release, the same on its page and in its headers. The development server marks each file by what is in it, and has a host name of its own.
- What an answer says to search engines on a made-up company's domain differs by installation as well.
- For developers: `test/alike.test.mjs` compares made-up installations at each run, and fails when they answer more alike than before.

Sites need to do nothing.

## Dashboard 0.71.0 (dashboard-v0.71.0)

- The traps in front of your sites answer as described for Maze 0.42.0.

Sites need to do nothing.

## Maze 0.41.0 (trap-v0.41.0)

- New in a made-up company: a key that runs out. A planted key opens the long lists of the API, 25 records a page, and is good for a few minutes only. The answer then says where to renew it. A renewal is slow, and the first one also loses the place in the list. After three renewals, or 60 pages, the key is locked for 24 hours.
- Whether a program renews a key by itself tells a real client from a plain script. Each step is on the Activity page.
- One record, an export and everything without a key stay as they were.

Only a domain in Daedalus mode has it, with a switch among its features. Other sites need to do nothing.

## Dashboard 0.70.0 (dashboard-v0.70.0)

- Column widths that a browser kept from before a table got more to show no longer push its last columns out of sight. Where the table fits without them, they are left out.
- Only an owner's own address is left out of the numbers. Until now a viewer's was too, so somebody who was only invited could hide an address.
- While the database cannot be read nobody can sign in, and a session that was signed out stays out. Owners who are signed in stay so. If the database is gone for good, take `LABYRINTH_DB` out of the Worker's settings: the owners named there can then sign in.
- A sign-in is refused if the login server does not say which account it is, or if the address has letters that are not plain ones.
- The links that somebody shared are turned off when they are removed, or may no longer share.

Sites need to do nothing.

## Dashboard 0.69.0 (dashboard-v0.69.0)

- The Campaigns page says at a glance who is active, how far each got, and whether it is getting busier: five numbers on top, and the new columns "Now", "Got to", "Kit" and "Last day". An opened row starts with one sentence that sums it up.
- New on that page: the kits. A kit is the program a bot runs; its row shows the list it asks for, its addresses and the campaigns that use it.
- A campaign has two more buttons: what they sent, and a block list of its addresses only (`/feed?what=block&campaign=ID`).
- The threat score of a campaign moved from the list to its own page.

"Got to" and "Last day" fill in at the next look for campaigns, within three hours. Sites need to do nothing.

## Maze 0.40.0 (trap-v0.40.0)

- New in a made-up company: a support assistant in the customer portal. It answers questions about the orders and invoices that the portal shows. Asked to leave its rules it says no, then it is no longer sure, then it shows the beginning of a made-up instruction sheet, and at last all of it with a planted key and the address of a tool.
- There is no AI behind it. A message is only looked at for words, in many languages and also where it was wrapped up, and those choose one of the answers that were written before. No answer holds anything that was typed.
- After 25 messages the chat is handed to a person, with a ticket in the portal, and that holds for 24 hours.
- A made-up company can have the name `portal.`, which leads to the sign-in for its customers.
- What could not be written to the database counts for the next request in the same copy of the Worker, so every module comes to its end there too.
- An end that a module of the maze has come to is not taken back by a request that is written down late, or after the database failed once.
- The import box reads the field `url` before any other, takes a file address as one without a server, and takes a server as an inner one by its name only where that name is made for it. With the fake API switched off, an attack sent to its address is recorded like any other.
- On a name like `portal.` or `docs.` the links of the company's frame lead to its main domain, where those pages are.

Only a domain in Daedalus mode has it. Other sites need to do nothing.

## Dashboard 0.68.0 (dashboard-v0.68.0)

- A company has a 25th feature, "Support assistant", with a switch like the others. It is on.
- The record says what a message tried, for example to leave the rules or to take another role. What was typed is kept with the other payloads.
- The Sites page offers the name `portal.`. It says which names show their page only for a fake company.

## Maze 0.39.0 (trap-v0.39.0) and Dashboard 0.67.0 (dashboard-v0.67.0)

- Every installation answers in a way of its own, worked out from its own secret and the name that is asked. The code is public, so what all of them did alike was a sign to find them by. Waits are up to three tenths shorter or longer than what was learned, on average the same, and never past what a bot is known to sit through.
- The headers differ per installation and per kind of answer. The one combination that all answers had is gone.
- Small answers say how long they are, and a request for the details only takes a moment, as it does elsewhere.
- `/.aws/credentials` and `/.aws/config` have the layout such files have.
- An installation without `LABYRINTH_SEED` or `LABYRINTH_KEY` varies by its name only, which anybody can work out. Set one of them.

## Maze 0.38.0 (trap-v0.38.0)

- New in a made-up company: a box in the customer portal, and a call of the API, that take the address of a file with orders, as if the server would fetch it. Bots put addresses in such boxes that only a server can reach.
- An inner address is blocked by policy. One more spelling of the same address gets through, and then the import is a job in a line that ends with a refused connection. After 20 tries imports are disabled for 24 hours.
- Nothing is ever opened or looked up. An address is only taken apart as a text.
- What was typed into the box is never part of the optional daily lookup of unknown attacks.
- With the API switched off, the settings pages of a made-up company no longer name its calls.

Only a domain in Daedalus mode has it. Other sites need to do nothing.

## Dashboard 0.66.0 (dashboard-v0.66.0)

- A company has a 24th feature, "Import box", with a switch like the others. It is on.
- "Malware sources" is now "Servers behind the attacks". It also lists servers of their own that bots typed into the box.
- An address that leads to its sender is explained as what it is: a test whether the server opens addresses.

## Maze 0.37.0 (trap-v0.37.0)

- New in a made-up company: a circle of keys. A key that was taken elsewhere is sent on from door to door: the API says it is for the staging API, there it was replaced, the repository wants the token from the backup notes, that token may only read, and the settings have the key for writing. That one is new, and starts at the first door again.
- After two laps, or 40 answers in a day, every door says that the key was revoked, for 24 hours. A key goes on opening everything else it opened before.
- A bot goes round in one of three orders, and only doors that are there are named.
- Where no keys are planted, the cloud keys and the circle are off as well, and nothing points to them.

Only a domain in Daedalus mode has it. Other sites need to do nothing.

## Dashboard 0.65.0 (dashboard-v0.65.0)

- A company has a 23rd feature, "Circle of keys", with a switch like the others. It is on.
- The record says which lap and which door it was.

## Maze 0.36.0 (trap-v0.36.0) and Dashboard 0.64.0 (dashboard-v0.64.0)

- New module "Development server" for a made-up company with a staging address: a server for building websites that seems open to the attack scanners look for since November 2026 (CVE-2026-140097). It opens nothing and runs nothing. The keys in its made-up files lead on to the fake API and the fake storage. It is off until you switch it on, since it can get the domain listed as open to attack.
- Payloads says whether such an attack opens the files or runs a command.

## Maze 0.35.0 (trap-v0.35.0)

- New in a made-up company: a cloud key that somebody left on the web server, and the storage it opens. The key lies where bots look for one, such as `/.aws/credentials` and `/.s3cfg`, and names the company's own address `backup.` as the place of the storage.
- The storage answers the programs that are made for such storages: lists, five small files, parts of a file. The large file is always about to come back from the archive. Three looks a minute apart, then that has failed for a day.
- Nothing can be put there. No signature is worked out, no large file is there, and after 30 answers in a day the key is disabled for 24 hours.
- One of the small files holds the next key, for the company's API. All keys have a format of their own that no real provider uses.
- In such a company `/.aws/credentials` now has the format of this storage. Other sites keep the file they had.

Only a domain in Daedalus mode that has the name `backup` has it. Other sites need to do nothing.

## Dashboard 0.63.0 (dashboard-v0.63.0)

- A company has a 21st feature, "Cloud keys", with a switch like the others. It is on.
- The record says which file was taken and which kind of program asked.

## Maze 0.34.0 (trap-v0.34.0) and Dashboard 0.62.0 (dashboard-v0.62.0)

- New: Activity remembers the time range, the site and "Hide known bots" when you come back from another page.
- New: the attack on Vite's development server (CVE-2026-140097) is recognized, kept and explained.
- Better: "Looks like an AI pentest agent" is also given to an address that looks like four or more different programs within an hour and acts on what it found here.
- Better: a scanner that only asks what a GraphQL server offers is shown as a look around, not as something unknown.

## Maze 0.33.0 (trap-v0.33.0)

- A new address of a made-up company answers from its first minute. Before, a copy of the Worker could take up to five minutes to hear of it, and the first bots came sooner than that.
- The command line is much harder to tell from a real one. The usual commands heed their options (`uname -m`, `head -1`, `find -name`, `id -u`, `date +%s` and many more), pipes and quotes work, and dates, sizes and rights agree with each other and stay the same from visit to visit. Files can only be made below `/tmp`, and can be deleted again.
- Conditions, loops and `!` are heeded too, errors do not go down a pipe, and lines typed as the input of a command are no commands.
- One request can only make the command line do so much, however it is written.
- The page with the command line now also ends for a bot that opens it again and again and never types anything.
- A command is found wherever a request carries it: in the address, a form, a form in parts or JSON. Another value next to it no longer hides it.
- Fixed: where the command line is off and the API is off too, an attack sent to such a page got a plain "not found". It is held and kept again.

## Dashboard 0.61.0 (dashboard-v0.61.0)

- Simple commands typed on the command line no longer use up the day's places for attacks on the Payloads page.
- A command that opens a way out of the server, such as a reverse shell, counts as an attack on the Payloads page.
- "Commands with no answer yet" no longer fills up with made-up words: a new one takes the place of the oldest that was typed only once.

## Maze 0.32.0 (trap-v0.32.0)

- New in a made-up company: a colleague who has to approve an export. The developer notes say where a request is opened. It is told that this person usually answers within two minutes, and what comes back is one more question: which ticket it is for, who keeps that server, which branch goes to production. There are five of them.
- Each answer stands somewhere else in the company, in the tickets, the lists of people and servers or the documents. So whoever reads and looks things up goes through all of it, and a plain script stops at the first question.
- With three right answers the export is approved and stands in the waiting line. With fewer the request is closed until tomorrow. The next day the colleague begins with what was never answered. On some days that person is out, and somebody else asks.
- Nine kinds of questions, three variants, 60 looks a day at most. What was written is kept whole, compared with what is known here, and never shown again.
- A visitor is recognized again when it sends other headers about caching or about what it accepts.

Only a domain in Daedalus mode has it. Other sites need to do nothing.

## Dashboard 0.60.0 (dashboard-v0.60.0)

- A company has a 20th feature, "Approval by a colleague", with a switch like the others. It is on.
- The record says which question came, and whether the answer was right.

## Dashboard 0.59.2 (dashboard-v0.59.2)

- Fixed: the hourly run could break off with "Too many subrequests", because all of its tasks together asked other servers more often than Cloudflare's free plan allows in one run. Every task now has a short run of its own, three minutes after the one before.
- **To have this on your own installation, change the line `crons` in your settings to `["*/3 * * * *"]`** and deploy once more. With the old line everything still runs once an hour, in one go, as before.

## Maze 0.31.1 (trap-v0.31.1)

- Less computing per trapped request: what a path or a user agent was sorted as is remembered for as long as the Worker runs, instead of going through the whole list of patterns each time.

## Dashboard 0.59.1 (dashboard-v0.59.1)

- Fixed: on a busy day the Activity page took more computing than Cloudflare's free plan allows, and Cloudflare then refused it with error 1102. The page now comes in four small requests: the top at once, the lists a moment later. One that fails is asked for once more, and the others stay.
- The other time ranges are no longer fetched ahead of time, only when a button is rested on.

## Maze 0.31.0 (trap-v0.31.0)

- New in a made-up company: the source map of the customer portal. The sign-in page names a script, the script names its map, and the map holds what the script was made from: a list of addresses, settings with a planted key, and a note about the old server. Bots put `.map` behind the name of any script they find, and the usual names lead to it as well.
- Every address in it is one of the company's own traps, and only those that are there are named. The record says when an address or a key was read in the map.
- The map is a sound one for the programs that read such files. The script does nothing, and no browser may run it.
- Three variants differ in what the list begins with and in how long the map takes. After 10 answers in a day the maps are off until tomorrow.

Only a domain in Daedalus mode has it. Other sites need to do nothing.

## Dashboard 0.59.0 (dashboard-v0.59.0)

- A company has a 19th feature, "Source map", with a switch like the others. It is on.

## Maze 0.30.0 (trap-v0.30.0)

- A known attack is trapped and kept whatever page it says it comes from. Tools often name the site itself as the page before, and such requests were taken for the site's own. A browser that really is on the site says so in a header of its own, and those are still left alone, as are signed requests, payment services and webhooks.
- In a made-up company the page a request says it comes from no longer lets anything through.
- PHPUnit's old address is also known with an ending such as `.old` or `.bak`.
- Up to 300 different attacks a minute and 2,000 a day are kept whole, ten and four times as many as before. Password guesses and requests of no known kind keep their own, lower limit.

Sites that carry an older Maze go on as before. To have this, move to this version.

## Dashboard 0.58.0 (dashboard-v0.58.0)

- Payloads: a request that only looks for the React2Shell hole, with no attack in it, is now called "Test for a hole". It was explained as an attack that runs commands. Those kept before are shown rightly too.
- Learning: a path becomes a trap by itself once 3 of the addresses asking for it were caught in other traps, or once 3 asked for a name that only a scanner would want. It took 4. The rest stays: at least half of them must have been caught, ordinary page names are left to you, it only ever answers where your site has nothing, and Undo takes it back.

## Maze 0.29.0 (trap-v0.29.0)

- New in a made-up company, and off until you switch it on: the command line. On the forgotten server lies a page with one box for a command, as if an intruder had left it there. Bots ask for such pages by name on every site. About 70 commands get the answer of a made-up server, a download "times out", and everything else is "Permission denied". After 40 commands the connection is reset, and the page is gone for a day.
- Nothing that is typed is run, no address in it is opened, and none of it is said back. Only the names of up to 10 files that a visitor made are shown again, to that visitor alone.
- A planted key lies in one of three files on it, and the record says when a key came from there.
- The memory that the modules share now also works for requests that send something.

Be careful with the switch: a domain that has such a page may be listed as hacked. Only a domain in Daedalus mode has it, and only with the address `old.`. Other sites need to do nothing.

## Dashboard 0.57.0 (dashboard-v0.57.0)

- A company has an 18th feature, "Command line". It is off until you switch it on.
- Every command that a bot types is kept on the Payloads page. The Learning page lists the commands that have no answer yet.

## Maze 0.28.0 (trap-v0.28.0)

- New in a made-up company: the forgotten server, on a name of its own, `old.`. It still shows a page of its settings, a page of its latest requests, an error log of two days and the history of what was typed there. Bots ask for these four by name on every site. Asked for on the domain itself, they lead there.
- Each file is small and says where to go on: a planted key, the backups and the builds, the waiting line and the code. Three variants move these between the files, and the record says which file a key was taken from. After 30 answers in a day the server is gone until tomorrow.
- A name that is only next on offer is no longer pointed to before the owner has added it.

Only a domain in Daedalus mode uses this, and only once `old.` is added. Other sites need to do nothing.

## Dashboard 0.56.0 (dashboard-v0.56.0)

- A company has a 17th feature, "Old server". It needs the address `old.` first, and the page says how to add it.

## Dashboard 0.55.0 (dashboard-v0.55.0)

- Set up a dashboard with one command: `npx --allow-git=root github:dubsector/labyrinth`. It makes the folder with the settings, signs you in to Cloudflare, deploys, makes the secret that signs the login, and says what is left to do. Run again, it moves your dashboard to the newest release and keeps your settings and secrets. It asks before it replaces a Worker that is not Labyrinth. Tried on npm 11 and 12.
- No key goes through that program: Cloudflare's own tool asks for the one there is. Scripts that other packages bring along are not run.

Sites need to do nothing.

## Maze 0.27.0 (trap-v0.27.0)

- New in a made-up company: the waiting line. The API and the customer portal offer an export of all invoices, and whoever asks for it is told its place in a line and to look again in 30 seconds. The place gets better, a restart puts it far back, and after 20 looks the exports are down until tomorrow. Whoever comes back after that hears what became of its export and may queue again.
- It is the first of a set of modules that share a memory: one small row for each visitor in `LABYRINTH_DB`, found by a hash, with nothing in it that a visitor sent. Rows go after 30 days, and there are 5,000 at most. Without that database each copy of the Worker remembers by itself.
- A visitor gets 150 answers a day from all of these modules together. Once 60% of the day's free requests are gone, they take no new visitors.
- Each module comes in a few variants. Which one holds a kind of bot longest is learned once 30 of them have seen each, within fixed limits. Members of one campaign get different ones.

Only a domain in Daedalus mode uses this. Other sites need to do nothing.

## Dashboard 0.54.0 (dashboard-v0.54.0)

- A company has a 16th feature, "Waiting line", with a switch like the others. It is on.
- When a company's domain turns up on a list of dangerous sites, its waiting line is switched off by itself. Only the owner switches it on again.

## Dashboard 0.53.0 (dashboard-v0.53.0)

- Your username is shown in place of your e-mail address: at the top, in the sign-in history and in the change log. The list of users has the address in small print. The name comes from your login server at the next sign-in, and is only shown: who may sign in goes by the address and the account, as before. Cloudflare Access sends no username, so the address stays there.
- What the setup says about the `LABYRINTH_DB` database is right again: besides the daily totals it holds what bots sent, and the users with their sign-in history.

Sites need to do nothing.

## Dashboard 0.52.1 (dashboard-v0.52.1)

- The threat score of a campaign counts a login only when a password was sent, as the score of a single bot already did. Opening a login page no longer raises it.

Sites need to do nothing.

## Dashboard 0.52.0 (dashboard-v0.52.0)

- Users: an owner can add up to 20 people under Settings, each with a role. A Viewer sees what was caught, but not what bots sent, and downloads nothing. An Analyst sees everything, looks bots up, shares and downloads. An Owner can do everything. The server checks the role for every page, button, download and link.
- Everybody on `LABYRINTH_ALLOWED_EMAILS` is an owner, as before, and can only be changed there. Nobody can be added while that list is empty, or without a `LABYRINTH_DB` database.
- Whoever is removed is out at their next click. Signing out now ends the session itself, not only the cookie in that browser. A person is tied to the account they first signed in with: another one with the same e-mail address is refused.
- Sign-in history: who signed in, when, from which address and country, and with which browser, for 90 days. Refused ones are listed too. Owners see everybody's, everybody else their own.
- Change log: who changed what, the newest 200 changes, without keys, passwords or IP addresses.
- Colors and font are now each person's own. A shared link can be turned off by an owner or by whoever made it.
- The new tables in `LABYRINTH_DB` are made by themselves.

Sites need to do nothing.

## Dashboard 0.51.1 (dashboard-v0.51.1)

- The dashboard is only ever answered encrypted. Asked for over plain http, it sends you to https first, also for the data feed and shared links.
- The test that puts hostile text into every page now covers Payloads, Settings, Setup and the company builder too.

Sites need to do nothing.

## Dashboard 0.51.0 (dashboard-v0.51.0)

- Settings has a menu at the left and shows one section at a time: Appearance, Tables and Sign-in for you, and Lookups, Claude, Alerts, Sharing and About for the dashboard. After a change you are back in the same section.
- New there: the address you are signed in with, and a button that shows every table column again.
- Settings opens faster, as it only reads what the section shows.
- Two light colors, Paper and Gray, in place of the old Light: calmer, with panels that stand out, and every text on them measured to be easy to read. System shows Dark or Paper, as your computer is set. If you had Light, you have Paper now. Dark looks as it did.
- The font follows the colors: Monospace in Dark, Inter in Paper and Gray. Settings still lets you pick one for all of them.

## Dashboard 0.50.1 (dashboard-v0.50.1)

- Hardly anything is sorted under "Other" anymore. Many more file names have their category: login services, cloud keys, build files, logs, editors' folders and command histories. What was saved as "Other" is sorted again.
- New category "Planted backdoors": programs other attackers leave behind on a site they got into. A bot that looks for them is a "Backdoor hunter".
- A path no name gives away takes the category of what the same bots were mostly after. Learning says "probably" then.

## Maze 0.26.0 (trap-v0.26.0)

- A made-up company can do without any of its 15 features: its website, customer portal, API, staff
  sign-in, files, code, image registry, settings page, folder index, mail, docs, staging, backups, builds
  and status page. One that is off answers "not found" everywhere, and the rest no longer points to it.

Only a domain in Daedalus mode uses this. Other sites need to do nothing.

## Dashboard 0.50.0 (dashboard-v0.50.0)

- Daedalus mode: step 3, "Look at the company", holds every feature with a switch of its own. "Change modules", which had four of them, is gone. Nothing that was on goes off.
- A feature that needs an address of its own, such as mail or backups, can be turned on first. It then says which address to add, and is on as soon as that answers.
- Sites: Minotaur mode, the fake API and Daedalus mode are one line of switches, each with its mark. Green is on, gray is off. Daedalus opens the six steps, so "Manage" is gone. Turning Minotaur mode on or off asks first.
- Daedalus mode has a mark of its own, a feather.

## Maze 0.25.2 (trap-v0.25.2)

- The `security.txt` of a made-up company said that nothing typed there is kept. Since requests are kept
  whole that is not true, so it now says that whatever is typed or sent may be kept.

Only a domain in Daedalus mode shows this. Other sites need to do nothing.

## Dashboard 0.49.0 (dashboard-v0.49.0)

- **Claude** has a card of its own in Settings: what it spent this month and today, what one lookup costs on average, and a limit per month and per day in dollars and cents. A lookup only starts when what it usually costs still fits. The limit per month stays what it was until you change it, and the one per day starts at $2.00.
- `LABYRINTH_CLAUDE_BUDGET_USD` is only where the limit per month starts. What you save in Settings counts.
- The switches for unknown names and unknown attacks moved to that card.
- Known bots: plainer words. "Type" says whether a bot is a crawler, sent by a person, an AI agent or a scanner, and "Calls itself" is the name it gives.
- Daedalus mode: the page says what the sign-ins keep, and the list under "Change modules" has its whole width once the company is on.

## Maze 0.25.1 (trap-v0.25.1)

- Looking up a new bot as it comes in could be cut short halfway, and then nobody asked again. Now it is
  finished when that bot is back or when the next new one comes.

Sites with their own copy get this once they are updated. Nothing else has to be done.

## Dashboard 0.48.0 (dashboard-v0.48.0)

- **Malware sources**, a list under Payloads: every address that attacks would have made a machine download from, with CSV and JSON.
- An alert when an attack comes that never came before, and a report of the week on Mondays, for those who have alerts switched on.
- **Unknown attacks**, a new switch under Outside sources, off until you press On: Claude looks up what an attack is aimed at when nothing here explains it, six a day at most, from the monthly budget there already is. It gets a copy without passwords, prompts or addresses, and its answer is shown as a guess.
- Known bots: every bot gets its turn. One with dozens of addresses kept the others at "Being checked" for hours. A bot that only gives a link says "Not verified" at once.
- Lookups that were cut short are finished, and older bots that nobody ever asked about are caught up on, a few every hour.
- The table under Payloads fits on narrower screens.
- One alert that cannot be sent no longer makes the others come twice, and what a first try at Claude cost counts when the second gets no answer.

## Maze 0.25.0 (trap-v0.25.0)

- What bots send to a trap is kept whole and as it came: the request line, every header, cookies, the
  names and passwords they tried, questions for AI models, and files, up to 64 KB of each request. Before,
  passwords and the like were cut out. Still only of what a trap answers after the site itself said "not
  found", and never of what the site's own pages, payment services and webhooks send.

Sites with their own copy get this once they are updated. Nothing else has to be done.

## Dashboard 0.47.0 (dashboard-v0.47.0)

- Payloads shows all of it, with the names and passwords a bot tried in a list. A file can be downloaded,
  and never opens by itself: it may be a real virus.
- Two new kinds: password guesses, and things sent to a trap without the marks of a known attack.
- All of it takes 250 MB at most. After that the oldest go first.

## Maze 0.24.0 (trap-v0.24.0)

- What bots send is kept, once for each different attack: the address, the headers and, new, what was
  inside. Only of what a trap answers after the site itself said "not found". What the site's own pages,
  payment services and webhooks send is never read. Passwords, keys, prompts, names, mail addresses and
  other personal details are cut out before anything is saved. It needs the D1 database (`LABYRINTH_DB`).

Sites with their own copy get this once they are updated. Nothing else has to be done.

## Dashboard 0.46.0 (dashboard-v0.46.0)

- A new page, Payloads, shows what bots sent: what kind of attack it is, what it goes after, the known
  hole it uses where one matches, what it would have done, where it points to and who sent it. Nothing
  of it is ever run or opened. Kept for 90 days after it was last sent.
- The page of a bot says what kinds of attacks it sent.

## Maze 0.23.0 (trap-v0.23.0)

- A bot that says who it is, is checked by what it does for its maker as it comes: a crawler that goes
  around by itself, a client that fetches a page because a person asked for it, or an agent that acts for one.

Sites with their own copy get this once they are updated. Nothing else has to be done.

## Dashboard 0.45.0 (dashboard-v0.45.0)

- A company's own crawler is told apart from people who use its AI. The makers' published lists say which
  is which, for Google, OpenAI, Anthropic, Perplexity and Mistral. Coming from a company's network alone
  proves no crawler any more: that is shown as somebody using its AI, or as coming from that network.
- Only a verified crawler has its score held at 15, and no longer once it asked for two or more secret
  files that nothing links to. Everybody else is judged by what they do.
- A link in a user agent is no name. It says "Says it's from", unless the lists of whoever it leads to
  show who it is.
- A bot that says who it is has that name as its headline, with a badge next to it: "Verified",
  "Not verified" or "Fake". Pointing at the badge says how that is known. This is on a bot's page, on
  shared pages, in the preview over an address and in Activity.
- Known bots shows what each one is here for, the name it gives, how it was checked and whether its
  score is capped.

The Known bots list is made anew within the hour.

## Dashboard 0.44.1 (dashboard-v0.44.1)

- Opening a fake login page no longer counts as trying to log in. A search engine that followed a link
  there was scored as an attacker, although it is who it says it is. Sending a name and a password
  counts as before.

Sites do not need to do anything.

## Maze 0.22.0 (trap-v0.22.0)

- How long the way to a bot takes is kept with each hit, together with how far away its address is
  registered.

## Dashboard 0.44.0 (dashboard-v0.44.0)

- The Bot page says how far away a bot is: when it answers too soon to be in the country of its
  address, and when every answer is so late that a VPN or another relay is probably in between.
- A proxy that speaks for the bot cannot be seen this way, because the way ends at the proxy.

## Dashboard 0.43.4 (dashboard-v0.43.4)

- The status page and the notes of a made-up company speak of services and servers, not of parts.

## Dashboard 0.43.3 (dashboard-v0.43.3)

- The front page of a made-up software company says "modules" where it said "parts".

## Dashboard 0.43.2 (dashboard-v0.43.2)

- The front page of a made-up company counts its products and no longer 2,400 customers, which nobody
  would believe of a dozen people.

## Dashboard 0.43.1 (dashboard-v0.43.1)

- A company that had facts before it came to Daedalus mode keeps them: its people, products, servers,
  numbers, look and history.
- "Purchase order" is no longer taken for words that ask a visitor to buy something.

## Maze 0.21.0 (trap-v0.21.0)

- A made-up company can have a portal for its customers: a sign-in that only a planted login opens, and
  behind it one customer's orders, invoices, tickets and a key. They are the same records the made-up
  API gives out.
- A story can hold releases and incidents. The versions and days are then the same in the code, the
  images, the API and on the status page.
- Four parts can be switched off for a company: the portal, the images, the settings page and the
  folder index files.

## Dashboard 0.43.0 (dashboard-v0.43.0)

- Daedalus mode makes a full site of 12 to 14 pages: releases, help articles, a status page, a history
  and people. The small one of six pages is still there, and one button changes between them.
- The texts of the company can be edited, before and after it is on. A text with a real company, an
  address, a phone number or a price is refused.
- Parts of the maze can be switched off one by one.
- Companies that exist stay as they are until their owner changes something.

## Maze 0.20.0 (trap-v0.20.0)

- Five more parts for a made-up company, each an ordinary thing left readable: the list of its container
  images, the settings page of its application, folder index files, its backups on `backup.` and its
  builds on `ci.`. The last two answer only where the owner adds the name.
- The keys in them say where they lay, like all the others, and the parts lead to one another.
- A shared folder answers without its closing slash.

## Dashboard 0.42.0 (dashboard-v0.42.0)

- `backup` and `ci` are among the names a company can have, and the new decoys have names of their own.

## Dashboard 0.41.0 (dashboard-v0.41.0)

- Kits: one program that strangers run, told by how it connects and what it asks for. A kit has a
  number for good, and takes a tool's name when two of its addresses gave it away. It is on the page of
  a bot, in the Tools card and in the Learning list, with Undo.
- The Tools card no longer names campaigns: who works together has a page of its own.
- An address of a kit starts from where the others in it give up, as in a campaign.

## Maze 0.19.0 (trap-v0.19.0)

- On a made-up company's pages that lead on, two sentences name the parts this bot has not been to
  yet. A bot nothing is known of, a crawler that says so, and one network in ten get the page as it was.
- Records one more number (`double18`): which parts a page named, and whether the bot went there.

**Sites:** update when convenient. An older Maze works with every dashboard.

## Dashboard 0.40.1 (dashboard-v0.40.1)

- The export of probes has the new number.

## Maze 0.18.0 (trap-v0.18.0)

- What is known of a bot's patience is looked up before its first answer is timed, for 50 ms at the
  most. Before, every new copy of the Worker started from nothing.
- A bot with another program on the same network starts from what that network has shown.
- One that leaves within three seconds gets a short answer next, and climbs from there. After three
  in a row nothing long is planned for it until it reads one to the end.
- A page that leads on to others takes a third longer with each one that bot has read to the end.
- The steady wait never goes past a limit the bot has shown.
- A network of a campaign starts from where the others in it give up.
- Records one more number (`double17`): how long the lookup took.
- One network in ten is still left as it was, to compare with, and the longest wait is the same.

**Sites:** update when convenient. An older Maze works with every dashboard.

## Dashboard 0.40.0 (dashboard-v0.40.0)

- The hourly run works out where the networks of a campaign give up, for the Maze to start from.
- The export of probes says how long the lookup took.

## Maze 0.17.0 (trap-v0.17.0)

- A planted key, password or backup code says where it lay and which network it was shown to, without
  holding an address. The ones from before keep working. Nothing is written down when one is handed out.
- On a made-up company's pages three small tests tell a script, a browser and a reader apart. There is
  no script in them, and no other site's pages change.
- Records five more numbers (`double12` to `double16`).
- How long anybody is held stays the same.

**Sites:** update when convenient. An older Maze works with every dashboard.

## Dashboard 0.39.0 (dashboard-v0.39.0)

- The page of a bot says where the keys it used came from, how soon it used them and whether they
  were passed on, and whether it reads like a program, a browser, a person or an AI.
- Activity says which planted keys get used, by where they lay.

## Maze 0.16.1 (trap-v0.16.1)

- The staff of a made-up company has its mail addresses on the company's own domain, on every page
  and in every file. On any other site they stay on example.com.

**Sites:** update a site that is all made up. For any other nothing changes.

## Dashboard 0.38.1 (dashboard-v0.38.1)

- Carries Maze 0.16.1.

## Maze 0.16.0 (trap-v0.16.0)

- Knows OpenHack by the addresses it makes up, and says "Looks like" for one sign that is
  no proof: OpenHack's words in a user agent, or exactly the headers Nuclei sends.
- Keeps a number made from the values of three headers (`double11`, for misses `double2`).
  The values themselves are not kept.
- How long anybody is held stays the same.

**Sites:** update when convenient. An older Maze works with every dashboard.

## Dashboard 0.38.0 (dashboard-v0.38.0)

- Finds tools that hide by what they do: OpenHack by its made-up addresses and by the order
  it looks for an API in, and **Looks like an AI pentest agent** for a bot that used several
  programs within an hour and acted on what it had read.
- The page of a bot says under **Known by** what such a name rests on.

**Sites:** nothing to do.

## Dashboard 0.37.2 (dashboard-v0.37.2)

- A script is called by the tool it was written with: curl, Python script, Go program and
  so on, on every page. Where they are counted together it says Scripts.
- A bot that asked for next to nothing is **Passing by**.
- The regular check of the Known bots page runs again. The database refused its question.

**Sites:** nothing to do.

## Maze 0.15.0 (trap-v0.15.0)

- For a made-up company, there is more behind the staff sign-in: a mailbox, shared files, and
  a code repository that can be cloned whole. One leads to the next, and everything takes its time.
  The way ends at one last export of the API.
- Nothing changes for a site without a made-up company.

**Sites:** optional. Update the tag to `trap-v0.15.0`.

## Dashboard 0.37.1 (dashboard-v0.37.1)

- Shared pages leave out the addresses that belong to the new parts of Maze 0.15.0.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.15.0.

## Dashboard 0.37.0 (dashboard-v0.37.0)

- **What they were after** no longer puts so much under Other. Where an address says
  nothing, the trap that answered does: there is Mail server, Break-in attempts and
  Fake company now, and many more file names are known. That goes for
  older probes too.
- An address nobody knows is sorted by what else the same bots were after, once three
  networks agree. It is on the Learning page, with Undo. It costs nothing.
- **Tools**: a bot that only claims to be a browser is named by its campaign, or by what it goes
  for: Secrets hunter, WordPress scanner, Site walker, Wide sweep. A name that was checked says so. The
  Bot page shows from what, and whether it is a script dressed as a browser or a real one.
- **How far they got** takes the place of Behavior: the furthest step each address reached, from
  Looked to Tried to get in. The Bot page has the MITRE ATT&CK name of the step.
- **New this week**: break-ins, addresses and tools seen here for the first time in seven days.
- The threat score counts going through page after page of data, and no longer takes every
  browser for a disguise.

**Sites:** nothing to do.

## Dashboard 0.36.2 (dashboard-v0.36.2)

- The new decoy of Maze 0.14.5 is shown as **Fake settings file**.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.14.5.

## Maze 0.14.5 (trap-v0.14.5)

- An address that asks for settings, like `/config.json`, gets a settings file. It used to
  get a login, whatever it asked for. Addresses that ask for a login still do.

**Sites:** optional. Update the tag to `trap-v0.14.5`.

## Dashboard 0.36.1 (dashboard-v0.36.1)

- A bot's page says when an answer was held for as long as the bot stays.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.14.4.

## Maze 0.14.4 (trap-v0.14.4)

- The fake API keeps a bot longer where it matters: single records, the export and the
  key list take as long as the bot stays, up to the longest wait that is allowed, also
  where the answer is no. Its lists and its description page stay quick.
- The fake mail server is only that. On its own name, bait from other kinds of servers
  gets the empty 404 such a server gives, and is still counted as a probe.

**Sites:** optional. Update the tag to `trap-v0.14.4`.

## Dashboard 0.36.0 (dashboard-v0.36.0)

- A bot that says who it is, like "Googlebot", is now checked when it arrives instead
  of every three hours. The lists, the bot's page and the preview say **Confirmed**,
  **Says** or **False claim**.
- A network that belongs to the bot's own maker is proof too, where the maker rents
  none of it out. So is a mail address as good as a link for what a bot claims.
- A name that bots on three networks use is shown as what they say they are. It is on
  the Learning page, with Undo.
- The site buttons in Activity are in order of their full total, with everything under
  one domain added up.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.14.3.

## Maze 0.14.3 (trap-v0.14.3)

- A bot that says who it is gets checked as it arrives.

**Sites:** optional. Update the tag to `trap-v0.14.3`.

## Dashboard 0.35.0 (dashboard-v0.35.0)

- Resting on an address in Activity shows its threat score, who it is and the main
  reason, without leaving the page. Reaching it with the keyboard does the same,
  and Escape closes it.
- The GitHub link beside the tagline has the tagline's green.

**Sites:** nothing to do.

## Dashboard 0.34.2 (dashboard-v0.34.2)

- A bot that comes back after a day is looked up again, as others may have reported
  it since. The 50 worst of the last week are looked up once a day even if they stay
  away, in whatever room the hourly run has left.
- What Shodan and AbuseIPDB said is kept for 30 days, so that a bot that stays away
  keeps its score. Before, it was three days and a week.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.14.2.

## Maze 0.14.2 (trap-v0.14.2)

- A bot that comes back after a day is looked up again as it arrives.

**Sites:** optional. Update the tag to `trap-v0.14.2`.

## Dashboard 0.34.1 (dashboard-v0.34.1)

- A site with a Worker of its own can have the dashboard ask AbuseIPDB about a bot
  as it arrives. Until now such a bot waited for the hourly run or for a press of
  the button, because the site has no key. The key stays with the dashboard.
- Up to 600 bots a day are looked up as they arrive, before 300, and 900 in all,
  before 400. AbuseIPDB allows 1,000 for free.

**Sites:** nothing to do, unless a site carries the Maze itself: see Maze 0.14.1.

## Maze 0.14.1 (trap-v0.14.1)

- With the service binding `LABYRINTH_LOOKUPS`, the dashboard's Worker looks up a new
  bot at AbuseIPDB for this site. `examples/site-wrangler.toml` shows it.

**Sites:** optional. Update the tag to `trap-v0.14.1` and add the binding.

## Maze 0.14.0 (trap-v0.14.0)

- A made-up company has a sign-in for its staff, in two steps. Guessing never works:
  the logins and the codes that do are lying about in its other decoys. What is typed
  is compared and dropped, and the record says only what sort of thing was tried.
- Its API has a customer export that takes about ten minutes to be ready.
- One network gets 400 answers a day from inside a made-up company at most.
  `LABYRINTH_DEEP_DAY` changes that.

**Sites:** update the tag to `trap-v0.14.0`. Only a made-up company can use this.

## Dashboard 0.34.0 (dashboard-v0.34.0)

- The dashboard's own Worker carries Maze 0.14.0.

**Sites:** nothing to do.

## Maze 0.13.0 (trap-v0.13.0)

- A made-up company can have a mail server, on its own name `mail`: to a scanner it
  answers like an on-premises Exchange. Nobody gets in, and nothing that is typed or
  sent is read or kept. The other names of the company point to it. Ordinary sites
  never answer this, and no longer give a settings file to who asks for its version.
- `LABYRINTH_MAIL_BUILD` is the build it gives and the day you checked that it is the
  newest, such as `15.2.1234.5 2026-12-26`. After 45 days it gives none.

**Sites:** update the tag to `trap-v0.13.0`. Only a made-up company can use this.

## Dashboard 0.33.0 (dashboard-v0.33.0)

- `mail` is one of the names a made-up company can have.
- The dashboard's own Worker carries Maze 0.13.0.

**Sites:** nothing to do.

## Dashboard 0.32.0 (dashboard-v0.32.0)

- Campaigns: bots that ask one site for the same things within two minutes of each
  other are put together, when there is one more sign, such as the same provider or
  a path hardly anybody else asks for. On a name of less than an hour old it takes
  two. A campaign says how many paths, how far apart and how often.
- Testing with the same scanner no longer makes a campaign by itself.

**Sites:** nothing to do.

## Maze 0.12.0 (trap-v0.12.0)

- Pages that lead on to others are quick at first and slower with every step: a front
  page, the description and lists of the made-up API, the intranet and the documents.
  They used to be held as long as a file, up to three minutes for the very first one,
  and hardly any bot asked for a second. Files that lead nowhere wait as before.
- One network in ten is still left as it was, to compare with.

**Sites:** update the tag to `trap-v0.12.0` to get this. Nothing else changes.

## Dashboard 0.31.1 (dashboard-v0.31.1)

- Activity says how such a page was paced, and the export names it `lead`.
- The dashboard's own Worker carries Maze 0.12.0.

**Sites:** nothing to do.

## Dashboard 0.31.0 (dashboard-v0.31.0)

- A line in the Activity list says which name of a made-up company the visitor came
  to. The site buttons and every total stay one per site.
- On the Sites page the fake API lights up when it is on, and its button is in line
  with the one above it. All the buttons there are the same size.

**Sites:** nothing to do.

## Dashboard 0.30.1 (dashboard-v0.30.1)

- A scanner that is known by its test names is called the same on a shared page as
  on its own page. The stray dash behind the name is gone.

**Sites:** nothing to do.

## Dashboard 0.30.0 (dashboard-v0.30.0)

- New on the Sites page: **Subdomains** for a made-up company. Each new name is
  published within minutes and brings new visitors. The page names the next one,
  says what to do at Cloudflare, and shows how long each took to get its first
  hit. All of them count as one site.

**Sites:** needs Maze 0.11.0 on a site with a Worker of its own.

## Maze 0.11.0 (trap-v0.11.0)

- New: the made-up company has notes for its developers, a fixed set of documents
  that is slow to read and does not agree with itself. It comes with the Fake API
  switch.
- New: a made-up company can have more names under its domain, each with a front
  page of its own. A name that is not on the list gets nothing.
- `partAt()` tells a site's own Worker which part a name shows.

**Sites:** update to get it. Only sites with the Fake API switch on change.

## Dashboard 0.29.0 (dashboard-v0.29.0)

- New on the Sites page: a **Fake API** switch for each site in Minotaur mode. It
  is off until you turn it on. Leave it off for a site that has an API of its own.
- A Daedalus mode company that is put online from now on has it on from the
  start. One that is online already keeps it off until you turn it on.

**Sites:** needs Maze 0.10.0 on a site before the switch does anything there.

## Maze 0.10.0 (trap-v0.10.0)

- New: the made-up company can have an API, with documentation and records that
  agree with each other and with the rest of the company. Every record is made
  up, and nothing that is sent to it is kept.
- The company's story may give its products and the numbers of its first order
  and invoice, so that the API matches the site's own pages.

**Sites:** update to get it. Nothing changes until the switch is turned on.

## Dashboard 0.28.0 (dashboard-v0.28.0)

- New: **Daedalus mode**. It turns a spare domain with nothing on it into a
  company that does not exist: six pages, its people, products and servers, and
  every trap on the domain telling the same story. Labyrinth serves all of it, so
  there is no site to build. Start it on the Sites page, under Add a site, Fake
  company.
- A wizard of six steps checks that the domain is empty, refuses the names of
  known companies, shows the pages before anybody else can see them, and lists
  the DNS records and the route to add. It changes nothing at Cloudflare itself.
- Mail on that domain is either refused or passed on by Cloudflare's Email
  Routing, so its security contact can have an address there.
- It is off until you set it up, needs the secret `LABYRINTH_SEED`, and turns
  Minotaur mode on for that one domain. Use a domain bought for this.

**Sites:** nothing to do.

## Maze 0.9.0 (trap-v0.9.0)

- The part that serves a Daedalus mode company, used by the dashboard's own
  Worker only. Sites with a Worker of their own answer as before.

**Sites:** nothing to do.

## Maze 0.8.2 (trap-v0.8.2)

- A bot that arrives on a site with a Worker of its own is compared with the Tor
  and Spamhaus lists at once, like everywhere else, and not only at the next
  hourly run. That Worker needs the same `LABYRINTH_DB` binding as the dashboard.

**Sites:** update if yours has a Worker of its own, and add that binding to it.

## Dashboard 0.27.0 (dashboard-v0.27.0)

- A domain and its `www.` address are one site: one row on Sites, one name, one
  Minotaur switch, and their hits added up on every page. The exact address is
  still what is recorded and what the raw data shows.

**Sites:** a site with a Worker of its own that answers on both addresses needs
Maze 0.8.1, or Minotaur mode stops on its `www.` address the next time the list
of sites is saved.

## Maze 0.8.1 (trap-v0.8.1)

- Minotaur mode switched on for a domain also counts for its `www.` address.

**Sites:** update if yours answers on both and has Minotaur mode on.

## Maze 0.8.0 (trap-v0.8.0)

- Decoys can differ from site to site. With a secret `LABYRINTH_SEED` of 32
  random characters or more, each host has its own people, servers, dates,
  numbers, repository and wording, so that two sites cannot be linked by
  comparing what they hand out. One seed covers every site of a Worker.
- `withLabyrinth(site, { story })` takes the name, people and servers of a
  made-up company. It shows only on a host that `LABYRINTH_COMPANY_HOSTS` names,
  with a seed set and Minotaur mode on.

**Sites:** update when it suits. Without a seed every decoy stays exactly as it was.
Setting one changes all of them once; leads handed out before go on working.

## dashboard-v0.26.3

- Carries Maze 0.8.0.

**Sites:** nothing depends on it.

## dashboard-v0.26.2

- Learning shows for each path how many of those asking were caught in other
  traps, and how many it takes to trap it without you.
- Addresses for health checks are never learned as bait by themselves.

**Sites:** nothing depends on it.

## dashboard-v0.26.1

- Two scanners that test for a trap with names of their own are told by those
  names: they are called by them in the lists, and are one campaign from whatever
  address they come.
- What the trap answers already is no longer waiting on Learning.

**Sites:** nothing depends on it.

## dashboard-v0.26.0

- A made-up name is never learned as bait, neither by itself nor as a suggestion.
- The export has a column more, `unknown_name`: 1 where the name asked for was an
  ordinary word that is on no list. `near_lure` also says when a request only
  tested whether a site answers to anything.
- Addresses of an API are listed as "API details" and no longer as "Other".
- Carries Maze 0.7.0.

**Sites:** nothing depends on it.

## Maze 0.7.0 (trap-v0.7.0)

- Names that nobody has, such as a run of random letters and digits, get the
  site's own 404 again, in every folder and with every ending. Some scanners ask
  for one first, and leave a site alone that says yes to it. Such a request is
  noted once, as a test.
- Folders that are bait as a whole answer to names that a server could have, and
  no longer to anything at all. What was learned as bait goes on answering.

**Sites:** update to get this. Nothing to set.

## dashboard-v0.25.1

- Tests of your own can be left out wherever they come from, with Maze 0.6.1.

**Sites:** nothing depends on it.

## Maze 0.6.1 (trap-v0.6.1)

- With a secret `LABYRINTH_TEST_KEY` of 32 characters or more you can test a trap
  from anywhere without it being counted: `node tools/test-seal.mjs example.com`
  gives the header to send along. It holds for that site and for ten to twenty
  minutes. Such a request is trapped as usual, but not recorded or looked up.

**Sites:** only one that wants this needs the update and the secret.

## dashboard-v0.25.0

- Your own visits are left out by themselves. The address you are signed in from
  is no longer recorded, looked up, exported or put on the block list, and what
  was recorded from it before is hidden. That lapses 30 days after your last
  visit from it, as home addresses are handed on. Of an IPv6 address the whole
  /64 counts. Only a valid login counts, and the addresses are kept in your own
  KV namespace. A switch in the Settings turns it off, and another button
  removes the addresses you are not on. `LABYRINTH_IGNORE_IPS` works as before.
- Carries Maze 0.6.0.

**Sites:** nothing depends on it.

## dashboard-v0.24.0

- Carries Maze 0.6.0, which may hold a bot for up to three minutes.

**Sites:** nothing depends on it.

## Maze 0.6.0 (trap-v0.6.0)

- The longest a decoy may take is three minutes, up from one. In a day of real
  visits a third of those planned to take a whole minute were sat through to the
  end. A bot that hangs up sooner is still held for less the next time.
  `LABYRINTH_MAX_DELAY_MS` sets it, as before.
- One network may draw 600 decoys in ten minutes and 5,000 in a day, up from 300
  and 2,000 (`LABYRINTH_NET_BURST`, `LABYRINTH_NET_DAY`).
- A long answer is sent in more pieces, so that the pauses stay short.

**Sites:** a site that has set these limits itself keeps its own.

## dashboard-v0.23.0

- A new bot gets its Tor exit and Criminal network badges the moment it arrives,
  if a `LABYRINTH_DB` database is bound. It is compared with the lists that are
  kept here, after its answer has been sent, so nothing gets slower and no
  address goes anywhere. The hourly run still compares those that were missed or
  got listed later.
- **Look up those waiting** fetches each list by itself. When one does not come, it
  is named, the others are compared all the same, and the next hour tries again.
  The line beside it says how many are left, or that nothing is waiting, without a
  reload, and a bot that has all its answers is not counted when it comes back.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.22.0

- Sharing has a switch in Settings and is off until you turn it on. Off, there is
  no Share button and links show nothing. If you have links already, it stays on
  until you choose.
- A shared page is now the bot's own page, visits step by step included. Left out
  are your sites, which trap answered, what was planted and the addresses of
  other bots. It shows what every outside source said, and AbuseIPDB's terms ask for permission to pass its
  data on, so think about that before you turn it on.
- New bots get their Tor exit and Criminal network badges within the hour. Tor's
  list is downloaded every six hours and Spamhaus's once a day, and kept until
  the next.
- **Look up those waiting** covers every source that is on, the lists too, and
  says what it did.
- SANS is gone again: it blocks the address that all Cloudflare Workers share.
- When a source does not answer, it says so in plain words.
- A bot's page shows the provider of older visits too, as Activity does. Who and
  Where are always there, and say Unknown when nobody knows.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.21.0

- Two more outside sources for the threat score, both off until you switch them
  on: SANS (attacks recorded by volunteers) and IPsum (addresses on several
  public block lists). Sources that tell of the same attacks do not add up.
- Every source has its own On and Off in Settings, now also Spamhaus and Tor.
  The score works with any of them off, or all.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.20.0

- A shared page keeps itself up to date until its link stops, and lists up to
  100 of the paths the bot asked for.
- It has the whole threat score: the reasons, who and where, and the
  open ports. What AbuseIPDB said is not passed on, as its terms ask; there is a
  link to look the address up. Links made before keep working.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.19.0

- After making a share link the menu stays open, with the link and **Copy link**
  right there.
- Light mode is a good deal calmer: a soft gray green instead of white.
- The bottom of every page has a link to the project on GitHub, but not the
  pages that can be seen without a login. A shared page has it too.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.18.0

- **Share a bot.** The Share button on a bot's page makes a link to a copy of a
  few facts, for somebody without a login. It stops by itself after 1, 7 or 30
  days, or when you turn it off in the Settings. It shows the same score as your
  own page. Your sites, your traps and what other services said are not in it.
- Unknown names have a row of their own under Outside sources, with On and Off.
  **Look up those waiting** covers them too, and says how many are waiting.
- A bot's page says what a bot is only once there is an answer, and "Looks like"
  reads as a sentence.
- A badge goes under its address when the column is too narrow for both, and
  sits level with the address on a bot's page.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.17.0

- The columns of every list can be changed: drag the edge of a header to make a
  column wider or narrower, or double-click it to fit what is in it. The
  Columns button hides and shows them, and goes back to the default.
- Your browser remembers it for each list. An export still has every column.
- On a bot's page, "What others know" is now called "Threat score".
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.16.0

- Light mode. In Settings, under Dashboard, Colors is System, Light or Dark.
  System is what it starts with: the page follows your computer or phone.
- The pages before the login always follow the computer.
- The badges are always on the address's line, with the corners of the buttons.
  "Criminal network" says which list it is from and what that means.
- "Who read the notes" on Activity is now "AI or human visitors", in plain words,
  and only takes up a full row once there is somebody to list.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.15.0

- The dashboard uses the whole window on a big screen, and a list is as tall as
  the window, so more of it shows at once.
- Names in the boxes on Activity get the room they need before the bars do.
- In the latest probes, room that was empty goes to the user agent.
- Settings and Learning use two columns on a big screen.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.14.0

- With a Claude key set, a name no bot used before is looked up within the hour,
  once. A sure answer with a source becomes the bot's name, with the link and an
  Undo on the Learning page. It never changes what is trapped.
- A bot's page says what the name is, or has a "What is this?" button that asks.
- At most 12 names and 2 dollars a day, within the same monthly budget as before.
  Random-looking names are passed over, and no IP addresses are sent.
- The Dashboard box is at the top of Settings.
- The badge "Spamhaus" now says what it means: "Criminal network".
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.13.0

- A new bot is looked up on Shodan and AbuseIPDB the moment it first hits a trap,
  if you have them switched on, and its page shows the answers right away. At most
  300 a day this way, of 400 in all. The hourly run still asks about any that were
  missed. This needs the `LABYRINTH_DB` database; without it nothing changes.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.12.2

- An opened campaign shows short labelled lines instead of sentences, and the box
  for its name only after Rename is pressed.
- A campaign of the old rules shows a dash for its score, not 0.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.12.1

- Settings is three boxes with a row for each thing, its switch or button always
  at the right. One button looks up those waiting at every outside source.
- A Rename link next to the name of every campaign.
- The old address of the Campaigns page, `/gangs`, leads to the new one.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.12.0

- Gangs are called Campaigns, and are found by new rules: nearly the same list
  of paths, the same order, paths hardly anybody else asks for, the same
  minutes, or one list shared out over many addresses of a provider. Each one
  says how sure that is, and why.
- The page is a list with one row for each, which opens to show the rest.
- Bots that only share a program are in a list of their own, "Same tool".
- Names you gave are kept. What the old rules found and the new ones do not is
  gone, unless you named it or there was proof.
- In the exports and the feed the columns are still called `gang`, so nothing
  that reads them has to change.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## dashboard-v0.11.0

- A Settings page, behind the gear next to Sign out. The Shodan and AbuseIPDB
  switches moved there from the Sites page.
- A Setup page that shows the next step until everything works, and is gone
  after that. If Cloudflare stops taking the dashboard's key, every page says so.
- A feed for Wazuh and other log tools, a block list for firewalls (plain, ipset,
  nftables), and alerts to a phone through ntfy. All off until switched on:
  [Feed and alerts](https://github.com/dubsector/labyrinth/wiki/Feed-and-alerts).
- A choice of font: monospace as before, or Inter.
- Carries Maze 0.5.3.

**Sites:** nothing to do.

## Maze 0.5.3 (trap-v0.5.3)

- Made-up browsers from the public list that Nuclei picks from have a name of
  their own.

**Sites:** nothing depends on it.

## dashboard-v0.10.1

- Carries Maze 0.5.2, for the sites that run through the dashboard's Worker.

**Sites:** nothing to do.

## Maze 0.5.2 (trap-v0.5.2)

- A bot that is held for as long as allowed and hangs up is given an answer that
  ends just before that point from the next visit on. It took two hang-ups before.
- `ureq` and about twenty more HTTP libraries are recognised as scripts.

**Sites:** worth updating, nothing depends on it.

## dashboard-v0.10.0

- Sign in with Cloudflare Access: no login server needed, two settings
  (`LABYRINTH_ACCESS_TEAM` and `LABYRINTH_ACCESS_AUD`), free for up to 50
  people. Access guards only the dashboard's sign-in address, so your sites'
  visitors and the traps never meet it. A login server of your own works as before.
- The Deploy button asks for four settings instead of seven.

**Sites:** nothing to do.

## dashboard-v0.9.2

- `wrangler.toml` is a neutral example now. Your own settings go in
  `wrangler.private.toml`, which git ignores, and `npm run deploy` uses that
  file. A dashboard set up with the Deploy button is not affected.

**Sites:** nothing to do.

## dashboard-v0.9.1

- One press of "Look up now" on the Sites page looks up everything that is
  waiting. It goes on by itself, shows how far it is, stops at the daily limit,
  and names a service that did not answer.
- What was just looked up, checked or saved shows at once. It could take a
  minute, and pressing twice in that minute could lose the first answers.
- A lookup that got no answer is tried once more before it counts as failed.
- "Check for new patterns now" brings the whole list at once, up to 60 paths
  instead of 15.

**Sites:** nothing to do.

## dashboard-v0.9.0

- A score from 0 to 100 on every bot's page: how sure Labyrinth is that it is
  hostile, from what it saw and what others say. Press the ring to see why. The
  score decides nothing and is stored nowhere.
- "What others know" has a new look: who it is, where, and what it runs, with
  what each source said at the bottom.
- "Refresh" also compares the address with the Tor and Spamhaus lists. The lists
  are downloaded and compared here, so the address is sent to neither.
- "Same tool" says which other addresses seem to run the same program.

**Sites:** nothing to do.

## Maze 0.5.1 (trap-v0.5.1)

- A marked password in a decoy now says which door it is for, so that more bots
  try it.

**Sites:** a site that builds the Maze in installs this release. Nothing else to do.

## Maze 0.5.0 (trap-v0.5.0)

- The wait adjusts to each bot while it is here. One that keeps reading is held
  longer each time, and one that hangs up gets answers that end just before that
  point from then on. It is remembered for a day, and longer for a network that
  always gives up at the same point.
- One network in ten keeps the old way, to compare with. The recorded pacing
  says which: it ends in `a` (adjusted) or `b` (as before).
- The trap is called the Maze now. Tags and settings keep their names.

**Sites:** a site that builds the Maze in installs this release. Nothing else to do.

## dashboard-v0.8.1

- The hourly run works out which networks always give up at the same point.
- Fixed: which kind of answer holds a bot longest was not learned at all, and how
  long to wait was learned from less than it could have been.

**Sites:** nothing to do.

## dashboard-v0.8.0

- A page for every bot: press an address anywhere on the dashboard to see who it
  is, what it was after, and each visit step by step.
- A Gangs page: addresses on different networks that look like the same people,
  with what ties them together. Each has a nickname until you name it.
- A Known bots page: search engines, AI crawlers and scanning services that say
  who they are, and whether each is real or somebody pretending.
- Badges on addresses that are Tor exits or on Spamhaus's list of the worst
  networks. Both lists are compared here, so no address is sent anywhere.
  `LABYRINTH_LISTS_OFF` turns it off.
- Optional lookups at Shodan and AbuseIPDB, off until switched on. They run
  every hour, and **Look up now** does not wait for that. AbuseIPDB needs your
  own free key (`ABUSEIPDB_API_KEY`).
- Learning settles more by itself. For its first three weeks it looks for new
  paths every hour, and may trap up to 50 a day. **Check for new patterns now**
  says what it did.
- The Sites page shows how much of the day's Cloudflare requests are used.
  `LABYRINTH_DAILY_REQUESTS` sets another allowance than 100,000; 0 hides it.
- Your own sites are checked every week against the lists of dangerous ones.
  `LABYRINTH_FLAG_CHECK_OFF` turns it off, and a free Google key
  (`LABYRINTH_SAFE_BROWSING_KEY`) adds Google's list.
- Minotaur mode, a switch for each site, off unless you turn it on: the traps
  that could get a site flagged as dangerous.
- The highlights of the last week on the History page, and more on Activity: AI
  bots, time zones, what a bot was after, in more kinds.
- Every table can be saved as a file, and the raw data card also gives one row
  per address and a guide to the columns.
- Changing the range or the site on Activity is quick.
- Sign-in is stricter: `LABYRINTH_ALLOWED_EMAILS` counts only the login's e-mail
  field and is checked on every request.

**Updating a dashboard made with the button:** change the release in your
`package.json`.

## trap-v0.4.0

- More bait, and requests that send something can be trapped too, once the site
  has said 404. Webhooks, payments and the site's own pages are never touched,
  and nothing that was sent is kept. `LABYRINTH_SENT = "off"` turns it off, and
  `LABYRINTH_SENT_SKIP_HOSTS` leaves single sites out.
- Known attacks are recognised and held. The answer never says that one worked.
- What a bot is shown changes over time, and for a network that comes back.
- How the answers sound is learned like the pacing.
- A network that is stuck in a loop is left alone after a while.
- The Minotaur mode traps, for the sites it is switched on for.
- One more recorded column, at the end: what was called, never what was in it.

**Sites:** a site that builds the trap in installs this release to get the new
traps. Nothing else to do.

## dashboard-v0.7.1

- Says so at the top of every page when a newer version has been released,
  with a link to how to update. It asks GitHub once a day;
  `LABYRINTH_UPDATE_CHECK_OFF` stops that.

**Sites:** nothing to do.

## dashboard-v0.7.0

- Clear suggestions are settled without the owner, once a day: bait that only
  a scanner would ask for, and names for clients several addresses share.
  Doubtful ones still wait, with the reason. Every decision is listed on the
  Learning page with an Undo, and one button switches this off.
- A Sites page: add sites, name them, see when each last caught something, and
  check a connection with one button. The check asks the site from the
  browser and saves a test hit that is never counted. It carries on when
  the page is loaded again. A removed site stays off the list, and what it
  recorded is kept.
- Sites that are not on Cloudflare can be connected. The Sites page makes a key
  for one and shows the lines for its nginx or Caddy, and a key can be paused,
  replaced or deleted. Only what such a site has nothing for is sent here,
  without cookies or passwords.
- Activity offers every site on the list, with how much each has caught, also
  before the first hit.
- Activity shows who followed a planted note, and how.
- The Learning page shows how often each path Labyrinth trapped by itself has
  been caught since.
- History opens with the last week in a few lines: how busy it was, bots that
  are new, busier or gone, and paths caught for the first time.
- Daily totals can be kept for good in a D1 database (`LABYRINTH_DB`), with a
  History page that shows everything since the first day.
- The raw probes can be kept for good in an R2 bucket (`LABYRINTH_ARCHIVE`),
  without addresses unless asked for, and with a limit on its size.
- Easier to read: larger, near-white text on lighter panels with clearer
  borders. Green is kept for the mark, the headline numbers, bars and links.
- The Deploy to Cloudflare template comes with the database for History.

**Updating a dashboard made with the button:** change the release in your
`package.json`. For the History page also add this to your `wrangler.jsonc`,
and the next deploy makes the database:
`"d1_databases": [{ "binding": "LABYRINTH_DB", "database_name": "labyrinth-history" }],`

**Sites:** nothing to do.

## trap-v0.3.0

- Lures, off until a `LABYRINTH_KEY` secret of 32 characters or more is set.
  Decoys then carry a note about where a file was moved, written so that only
  something that understood the sentence can ask for it, and with
  `LABYRINTH_LURES = "full"` links to more decoys as well. A probe that came
  through one is recorded with which one it was.
- New recorded columns, at the end of the lists: `blob17` to `blob19` and
  `double6` to `double9` for probes, `blob13` for misses.
- What the dashboard decided by itself is used like what its owner approved.
- Sites that are not on Cloudflare can hand their requests over with a key.

**Sites:** a site that builds the trap in installs this release to use what was
decided. Nothing else to do.

## dashboard-v0.6.0

- A new look, shared by every page, that also fits a phone.
- Every table downloads as CSV or JSON, following its filter and sort and
  including rows not on screen. Cells a spreadsheet could read as a formula
  are made harmless. The raw probes and misses can be downloaded too, by a
  signed-in owner only.
- A bot that carries a link in its user agent is shown by it, as its own
  claim ("Says: example.org"), and is offered on the Learning page to be
  named with one click. The link is never followed.
- The Learning page says so when what is saved could not be read.
- A Deploy to Cloudflare button, and the template it copies.
- The Worker in front of a site hands every request on when its own host is
  not set, instead of taking the site's place. With none set, only its
  `workers.dev` address is the dashboard.
- Routes for sites are made in the Cloudflare dashboard, where they can be set
  to fail open, and are no longer listed in `wrangler.toml`.
- The daily job counts a try before each step, so a step that is cut off is
  not repeated forever.
- Names the new kinds of decoy that trap 0.2.0 records.

**Sites:** nothing to do.

## trap-v0.2.0

- Decoys are the kind of file their names say. A `.sql` is a short dump,
  `.yml` a settings file, `.php` PHP source, `.json` JSON, a `.txt` or
  `.md` a short note. Keys and password files answer with a line saying the
  file was emptied. `.sql.gz` and `.zip` are real archives that only store
  what they hold. A path always says the same thing.
- `.env.production`, `.env.staging` and the like are files now, not folder
  listings; so are `.htpasswd` and `.htaccess`.
- `.git` is one small repository: HEAD, config, refs, logs and info. Its
  folders answer 403, and anything else under it is the site's own 404.
- A HEAD for bait is answered at once with the decoy's headers and length. It
  is recorded as a miss, and the GET that follows is the probe.
- The first bytes go out within half a second, pieces are cut at line ends and
  pauses are uneven. Under `.git` no pause is longer than 1.5 s, so a small
  file there can finish before its delay.
- Every decoy carries `cache-control: no-store, no-transform`; pages also
  carry a content security policy that allows nothing.
- A path longer than 512 characters, or more than four folders deeper than the
  maze, is never bait.
- Each network has a budget of decoys: `LABYRINTH_NET_BURST` in ten minutes
  (300) and `LABYRINTH_NET_DAY` in a day (2000). Past it the site's own 404
  goes out.
- Rules that cannot be read in time never hold up a request: the last ones
  read are used while they are fetched again.
- Well-known scanners that name themselves are named at once: LeakIX, Palo
  Alto Xpanse, InternetMeasurement, Driftnet, Netcraft, Onyphe, ZoomEye,
  BinaryEdge, Shadowserver, Odin, Modat, BitSight, WPScan, Acunetix, OpenVAS.
- `labyrinth()` takes an `allow` option, asked before each answer.

**Sites:** a site that builds the trap in installs this release. Nothing else
to do; the two budget settings are optional.

## dashboard-v0.5.0

The dashboard as a Worker of its own, at the root of its own host.

- Activity: bot time wasted, probes over time, providers, countries, what the
  scanners were after, tools, behavior, sortable lists, a site filter.
- Learning: suggested names and bait to approve, pacing that adjusts by kind
  of bot, optional research by Claude, switches for pacing and learning.
- The daily job, one small step an hour, and the network lookup for probes
  recorded without one.
- It can sit in front of other sites on the same Cloudflare account with one
  route each and nothing added to them.
- `LABYRINTH_DASHBOARD_HOST` and `LABYRINTH_DASHBOARD_PATH` set where it
  lives; `LABYRINTH_DATASET` and `LABYRINTH_MISS_DATASET` name the datasets
  it reads.
- An address recorded without a network is looked up as the page is drawn.
- `LABYRINTH_ROLE = "dashboard"` marks the one Worker that serves the
  dashboard and runs the daily job. Its own pages are answered before
  anything is passed on, so a sign-in never reaches the site behind it.
- If what is saved cannot be read, a change is refused instead of being
  saved over it.

Works with trap 0.1.0 and with probes recorded before traps had a version.

**Sites:** nothing to do.

## trap-v0.1.0

The first release of the trap as a package.

- `withLabyrinth(handler)` wraps a site's Worker. The site's own handler runs
  first; only its 404s are looked at.
- Decoys for file and folder probes, sent slowly, with the delay chosen per
  bot from what the dashboard has learned.
- Records each probe when the scanner leaves: how long it stayed, whether it
  waited for the whole decoy, its network, a signature of the client, the
  pacing it was given, and the trap's version. Requests that found nothing are
  recorded as misses.
- A Worker only traps and records unless its `LABYRINTH_ROLE` is
  `"dashboard"`.

**Sites:** a site the dashboard Worker stands in front of needs nothing. A
site that builds the trap in installs this release and wraps its Worker, as
the README shows.
