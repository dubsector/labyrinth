<p align="center"><img src="assets/logo.svg" width="128" alt="Labyrinth: a green pixel minotaur"></p>

# Labyrinth

**Those who dare enter the Labyrinth.**

A honeypot that wastes bots' time. It is for the ones that probe every site for
files that should not be there: it answers them slowly, with decoys, and shows
how much of their time that took. It has two parts: the **Maze**, which stands
in front of your sites, and the **Dashboard**. It runs on Cloudflare Workers and fits the free plan.

Labyrinth is still before version 1.0. It runs every day on real sites, but settings and
pages can change between versions, and the [changelog](CHANGELOG.md) says when you need to do something.

![The dashboard, with made-up data](assets/dashboard.png)

- **Your site comes first.** Labyrinth only looks at what your site has already answered with a 404.
- **A trap, not a weapon.** Everything it sends is inert: placeholders, made-up people, files that lead nowhere.
- **It learns.** It works out what holds each kind of bot the longest, and every decision can be undone.
- **It experiments.** The maze of a made-up company tries small differences, keeps what holds bots longest, and shows how sure it is. The data is yours to download. If you like, Claude writes new lines for it and sums up the week, with your own key and within a limit you set.
- **It tells bots apart.** Campaigns puts addresses that look like the same people together, Known bots tells the real Google from a fake one, and every bot gets a score from 0 to 100.
- **It shows them live.** A globe with a maze above it, and a line for every bot that walks in: where it comes from, which Cloudflare data center caught it, and what it was after.
- **It shows what bots send.** Payloads explains every attack that reached a trap or a page that is not there, and, where you switch it on, known attacks on your own pages, and which of the planted passwords came back. What was really sent can be kept whole in [the vault](wrangler.vault.toml): locked, in a Worker of its own, and read only by you.
- **It names the worst.** Most wanted lists the ten most dangerous visitors, and Reports writes the text for a hosting company whose bots keep coming. You send it yourself.
- **It checks itself.** The Health page shows whether everything the dashboard does by itself worked, and your phone hears when something fails.
- **It works with your other tools.** A block list for your firewall, a feed for Wazuh, alerts to your phone through ntfy, and lookups at Shodan and AbuseIPDB. All off until you switch them on.

![The Live page, with made-up bots](assets/live.png)

## Quick start

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dubsector/labyrinth/tree/main/labyrinth-dashboard)

1. Press the button. It sets up a dashboard of your own.
2. Set up the login, with Cloudflare Access (free for up to 50 people) or a login
   server of your own: see [After you deploy](#after-you-deploy).
3. In Cloudflare, open your site, then **Workers Routes**, then **Add route**.
   Route `example.com/*`, your new Worker, and **Fail open**.
4. On the dashboard's Sites page, press **Check connection**. The Setup page shows
   what is still missing, and is gone once everything works.

Rather in a terminal? `npx --allow-git=root github:dubsector/labyrinth` does steps 1 and 2
with you, and run again it updates your dashboard. It needs [Node](https://nodejs.org) and Git.

Other ways, for sites that are not on Cloudflare too:
[Add it to a site](https://github.com/dubsector/labyrinth/wiki/Add-it-to-a-site).

### After you deploy

The dashboard stays locked until its login is set, and it needs to know its own
address before it stands in front of a site.
[Step by step](https://github.com/dubsector/labyrinth/wiki/The-dashboard#after-you-deploy).

### Updating a dashboard

Change the version number in your copy's `package.json`.
[Step by step](https://github.com/dubsector/labyrinth/wiki/The-dashboard#updating-a-dashboard). What is new:
[CHANGELOG.md](CHANGELOG.md).

## More

- [Add it to a site](https://github.com/dubsector/labyrinth/wiki/Add-it-to-a-site): every way to put it in front of a site, on Cloudflare or not
- [The dashboard](https://github.com/dubsector/labyrinth/wiki/The-dashboard): setting it up, updating it, what it shows
- [What it does to your site](https://github.com/dubsector/labyrinth/wiki/What-it-does-to-your-site): what it touches, records and sends, and what it never does
- [Settings](https://github.com/dubsector/labyrinth/wiki/Settings): every setting and switch
- [Feed and alerts](https://github.com/dubsector/labyrinth/wiki/Feed-and-alerts): the feed for Wazuh and other log tools, the block list, alerts to your phone
- [Traps](https://github.com/dubsector/labyrinth/wiki/Traps): what it answers, and what it never touches
- [Learning](https://github.com/dubsector/labyrinth/wiki/Learning): how it tunes itself, and what it asks you
- [Keeping the data](https://github.com/dubsector/labyrinth/wiki/Keeping-the-data): history, the raw copy, export
- [Development](https://github.com/dubsector/labyrinth/wiki/Development): what is in the repository, previews and tests

Found a security hole? [SECURITY.md](SECURITY.md). Want to help? [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GNU General Public License, version 3](LICENSE).
