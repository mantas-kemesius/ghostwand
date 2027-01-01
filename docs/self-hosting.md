# Hosting it yourself

The app needs no server: it works on your computer with your own Claude Code. The server in `apps/server` does two things: it tells installed apps about new versions, and it leads people to the right download. You need your own only if you publish your own version of Ghostwand. In that case give it another name and icon ([TRADEMARK.md](../TRADEMARK.md)) and offer your source ([LICENSE](../LICENSE)).

## The server

It is a Cloudflare Worker. You need a Cloudflare account and Node 24.

```sh
cd apps/server
npm install
npx wrangler login
npm run deploy
npx wrangler secret put GITHUB_TOKEN
```

| Setting | Where | What it is |
|---|---|---|
| `REPO` | `vars` in `wrangler.jsonc` | The repository whose releases it offers, as `owner/name` |
| `GITHUB_TOKEN` | A secret | A token that can only read public repositories. Without one GitHub may refuse to answer, because it counts questions per address and many Workers share one |

Before you deploy, change `routes` in `wrangler.jsonc`: put your own domain there, or remove the line and it answers at `https://ghostwand-server.<you>.workers.dev`.

On your own computer, `npm run dev` starts it at `http://localhost:8787`. Cloudflare's runtime is open source too ([workerd](https://github.com/cloudflare/workerd)), if you would rather not use their service.

## The app

Put the address of your server in `site` in `apps/desktop/package.json`, then build it as in [releasing.md](releasing.md). Your copies then ask your server for updates, not ours. While `site` is empty, the app never asks anyone.
