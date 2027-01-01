<p align="center"><img src="docs/logo.png" alt="" width="96"></p>

<h1 align="center">Ghostwand</h1>

<p align="center">Make short videos by talking to Claude, and watch them change.</p>

<p align="center"><a href="https://ghostwand.com"><b>ghostwand.com</b></a> · <a href="#get-started">Get started</a> · <a href="docs/how-it-works.md">How it works</a> · <a href="docs/self-hosting.md">Host it yourself</a> · <a href="CONTRIBUTING.md">Help out</a></p>

<p align="center"><img src="docs/demo.webp" alt="Ghostwand at work: someone asks for a robot arm in 3D, Claude builds it piece by piece, checks it and changes it scene by scene, and the finished video plays." width="900"></p>

<p align="center"><sub>A real video being made, shortened and sped up.</sub></p>

Free and open source, for Mac, Windows and Linux. Say what the video should show, or paste a link to your website. Ghostwand picks the strongest of several ideas, draws it in 2D or 3D and adds sound. Then you say what to change, and export it for TikTok, Reels and Shorts.

- **No templates, no stock footage.** Claude draws every picture, movement and sound from scratch.
- **Point and change.** Click a scene or anything in the picture and say what should be different. Every version is kept.
- **Judged before you see it finished.** A second Claude that knows nothing about the idea marks each new video, and weak ones go back.
- **Your own Claude.** Ghostwand starts the Claude Code you already have. It never sees your login or a key, and your projects stay on your computer.

## Get started

You need [Claude Code](https://claude.com/product/claude-code), signed in with your own account, and a Mac with Apple silicon, Windows 10 or 11, or Linux. Then download Ghostwand from [ghostwand.com](https://ghostwand.com) or from the [releases](https://github.com/mantas-kemesius/ghostwand/releases/latest).

Or run it from the source, with Node 24 or newer:

```sh
git clone https://github.com/mantas-kemesius/ghostwand
cd ghostwand/apps/desktop
npm install
npm run dev
```

## What is in here

| | |
|---|---|
| [`apps/desktop`](apps/desktop) | The app |
| [`apps/server`](apps/server) | The server the app asks for updates |
| [`docs`](docs) | [How it works](docs/how-it-works.md), [hosting it yourself](docs/self-hosting.md), [releasing](docs/releasing.md) |

Everything is TypeScript. The whole app and its server are here, and nothing in them is held back for a paid version. Only the marketing pages of our website are not.

## Licence

Ghostwand is under the [GNU AGPL, version 3](LICENSE). You may use, change and share it, also at work. If you give others a changed version, or let them use one over a network, you have to offer them its source under the same licence. What you make with Ghostwand is yours.

The name and the logo are not part of that: see [TRADEMARK.md](TRADEMARK.md). Parts made by others keep their own licences: see [THIRD-PARTY.md](apps/desktop/THIRD-PARTY.md).

Ghostwand is an independent project. It is not made, endorsed or supported by Anthropic. Claude is a trademark of Anthropic.
