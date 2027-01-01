# The server

A small [Cloudflare Worker](https://developers.cloudflare.com/workers/). Installed apps ask it for updates, and it leads people to the right download. [Hosting it yourself](../../docs/self-hosting.md) says how to run your own.

- `/api/update?version=0.1.0&arch=arm64` is asked by every installed app. 204 means nothing newer, 200 gives the `.zip`. Windows and Linux add `platform=win32` or `linux`, and get their files from `/api/update/files/latest.yml`, `latest-linux.yml` and the names in there.
- `/download` leads to the newest app for the computer that asks; `/download?for=mac`, `windows`, `linux` or `appimage` to that one.
- `/api/releases` lists every version, its notes and the systems it is finished for.

Never change the first two: installed apps depend on them. Everything comes from the releases on GitHub and is kept for five minutes, so nothing here has to change for a new version. A release counts for a system only when all its files are there (`src/systems.ts`).

```sh
npm install
npm run dev
npm run check && npm test && npm run build
```

Our own, at `api.ghostwand.com`, is connected to this repository: Cloudflare checks and deploys every push to `main` that changes something in this folder.
