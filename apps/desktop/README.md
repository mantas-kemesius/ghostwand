# The app

```sh
npm install
npm run dev
```

| | |
|---|---|
| `desktop/` | The window around everything: starts the server, takes pictures and films, updates itself, builds the downloads |
| `server/` | The local server: projects, Claude, its tools, voice and exports. It only listens to this computer |
| `web/` | The page in the window |
| `shared/` | What both of them use: sound, scenes, checks, types |
| `native/` | A small helper for the Mac, and the script that makes the sound effects |
| `test/` | Tests, and the whole app once with a stand-in for Claude |

[How it works](../../docs/how-it-works.md) says what each part does and why. [CONTRIBUTING.md](../../CONTRIBUTING.md) says how to help.
