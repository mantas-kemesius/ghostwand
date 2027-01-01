# Helping with Ghostwand

You need a Mac, Windows or Linux computer, Node 24 or newer, and Claude Code installed and signed in.

The app:

```sh
cd apps/desktop
npm install
npm run dev     # opens the app, running straight from this folder; saving a file updates it
npm run check   # the types
npm test
npm run try     # the real app, from an idea to a finished video, with a stand-in for Claude
```

The server, a Cloudflare Worker. No account is needed to work on it:

```sh
cd apps/server
npm install
npm run dev
npm run check && npm test && npm run build
```

On Ubuntu 24.04 and newer, Electron started from a folder needs this once, in `apps/desktop`: `sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox`.

`npm run dev` in `apps/desktop` uses your real projects. For a separate empty copy, start the app with `GHOSTWAND_USER_DATA=<folder>`.

- Read [docs/how-it-works.md](docs/how-it-works.md) first: it says what each part does and why.
- Keep it small. Ghostwand is changed by talking to Claude, so a better tool for Claude beats another button for people.
- Everything is TypeScript. Node and Electron run the files in `apps/desktop` as they are and only leave out the types, so nothing that would need compiling works there: no `enum`, no `namespace`, and imports name the file with `.ts`.
- It has to work on a Mac, Windows and Linux. What differs is kept in `server/system.ts`, `server/plain-voice.ts`, `web/os.ts` and `desktop/`. GitHub tries every pull request on all three.
- A change in behaviour comes with a test in `test/`. Tests never call Claude or any paid service.
- Never commit a key. Settings go in a `.env` file, which git ignores.
- For something big, open an issue before you build it.
- Found a security problem? Do not open an issue: see [SECURITY.md](SECURITY.md).

With your first pull request you agree to the [contributor licence agreement](CLA.md): you keep the rights to your work, and the project may license it along with the rest.
