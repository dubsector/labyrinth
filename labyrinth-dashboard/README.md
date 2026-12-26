# A Labyrinth dashboard

[Labyrinth](https://github.com/dubsector/labyrinth) is a trap for the scanners
that probe web sites for files like `/.env` and `/.git/config`. This is its
dashboard as a Worker of your own: it shows what the traps caught, runs the
daily learning, and traps whatever probes its own address. The "Deploy to
Cloudflare" button in Labyrinth's README copies this folder into a repository
on your account and deploys it from there.

There is no code here. `worker.js` hands over to the Labyrinth release that
`package.json` names, and the rest is settings:

| | |
|---|---|
| `wrangler.jsonc` | The Worker: its two datasets, its KV namespace, the hourly trigger. The comments say what each line is for. |
| `.dev.vars.example` | The names of the secrets, which is how the setup page knows what to ask for. It never holds a value. |
| `package.json` | Which release runs, and what the setup page says about each secret. |

## After the first deploy

Labyrinth's README has these steps in full, under
[After you deploy](https://github.com/dubsector/labyrinth#after-you-deploy).
In short:

- The Maze works at once, on the Worker's `workers.dev` address. The dashboard
  answers "Dashboard locked" until a login is set up, with Cloudflare Access or
  a login server of your own
  ([how](https://github.com/dubsector/labyrinth/wiki/The-dashboard#the-login)),
  and shows no data until the two secrets for reading it back are set.
- Secrets are set on the setup page, later under the Worker's Settings,
  Variables and Secrets, or with `npx wrangler secret put NAME`. Never write
  one into a file here.
- Before this Worker is put in front of a site, set `LABYRINTH_DASHBOARD_HOST`
  in `wrangler.jsonc` to the dashboard's own host. Without it the Worker hands
  the site's requests on untouched and traps nothing there.
- To run a later release, change the version in the address in `package.json`
  and push to the branch Cloudflare deploys from.

## License

GNU General Public License, version 3, like Labyrinth itself: see
[LICENSE](LICENSE).
