# Contributing

Bug reports, ideas and pull requests are welcome. For anything bigger than a
fix, open an issue first, so that no work is wasted.

A security hole goes to [SECURITY.md](SECURITY.md), not into an issue.

## Running it

You need Node 24.18 or later. There is nothing to install and no account to have.

```
npm test          every test, about a minute
npm run lint      the house rules a test cannot see
npm run types     TypeScript looks over the files that begin with // @ts-check (after npm install)
npm run preview   the dashboard's pages from made-up data, in preview-out/
```

All three run on every pull request.
[What is in the repository](https://github.com/dubsector/labyrinth/wiki/Development).

## What a change has to keep

1. **The site comes first.** Labyrinth only acts on what the site has answered
   with a 404. What a page refused with a 405 may be kept, and the answer stays the
   site's own. If anything in here fails, the visitor gets the site's own answer.
2. **Nothing it sends does harm.** No decompression bombs, nothing that runs, no
   real secrets, no links to other people's sites.
3. **What a bot sends is kept in the vault and nowhere else.** The vault (`src/vault.js`)
   locks it. Records, logs and the dashboard's database get the cleaned copy that
   `src/copy.js` makes, and not a
   word more. The dashboard may ask for the text of one, for its owner and as plain text,
   and keeps it nowhere (`src/vault-show.js`).
4. **Everything a bot sends is hostile.** It is escaped where it is shown, and
   never becomes part of a query.
5. **It fits the free plan.** 10 ms of processor time and 50 outside requests a run.
6. **A trap that could get a site flagged as dangerous goes behind Minotaur
   mode,** which is off unless the owner turns it on.

A fix comes with a test that fails without it. Use made-up data: addresses from
`192.0.2.0/24`, `198.51.100.0/24` or `203.0.113.0/24`, and hosts under `example.com`.

By contributing you agree that your work is under the
[GNU General Public License, version 3](LICENSE).
