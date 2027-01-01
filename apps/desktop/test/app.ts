// Starts the real app, as a person would, and goes from an idea to a finished video: `npm run try`, or `node test/app.ts <built app>`.
// Claude is played by fake-claude.ts, the projects are in a folder of their own. Pictures of the window go to GHOSTWAND_SHOTS.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), built = process.argv[2], data = mkdtempSync(join(tmpdir(), "ghostwand try ")), shots = process.env.GHOSTWAND_SHOTS ?? join(data, "shots");
const free = () => new Promise<number>((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => r(port)); }); }), nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const [port, debug] = [await free(), await free()], home = `http://127.0.0.1:${port}`, log = join(data, "claude.json"), say = (t: string) => console.log(`✔ ${t}`);
mkdirSync(shots, { recursive: true });
const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
const app = spawn(built ?? createRequire(import.meta.url)("electron"), [...(built ? [] : [root]), `--remote-debugging-port=${debug}`, ...(process.env.GHOSTWAND_FLAGS?.split(" ") ?? [])], { env: { ...env, GHOSTWAND_USER_DATA: data, GHOSTWAND_PORT: String(port), CLAUDE_BIN: join(root, "test/fake-claude.ts"), FAKE_LOG: log }, stdio: ["ignore", "inherit", "inherit"] });
let gone = false; app.on("exit", () => { gone = true; });
const until = async <T>(what: string, f: () => Promise<T>, ms: number): Promise<NonNullable<T>> => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (gone) throw new Error(`The app closed while waiting for ${what}`); if (Date.now() > end) throw new Error(`Waited too long for ${what}`); await nap(300); } };
const api = async (path: string, body?: object): Promise<any> => { const r = await fetch(`${home}/api/${path}`, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
/** The window, through Chromium's own debugging door. */
async function page() {
  const t = await until("the window", async () => (await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find((x: any) => x.type === "page" && x.url.startsWith(home)), 60_000);
  const ws = new WebSocket(t.webSocketDebuggerUrl), wait = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d.result); };
  const send = (method: string, params = {}) => new Promise<any>((r) => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  return { js: async (expression: string) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value, shot: async (name: string) => writeFileSync(join(shots, `${name}.png`), Buffer.from((await send("Page.captureScreenshot")).data, "base64")) };
}
try {
  await until("the app", () => api("state"), 90_000); say("the app starts");
  const setup = await api("setup"); assert.deepEqual([setup.installed, setup.signedIn, setup.ffmpeg], [true, true, true]); say("Claude Code and ffmpeg are found");
  const w = await page(); await nap(1500); await w.shot("1-welcome");
  await api("welcomed", {});
  const { id } = await api("drafts", { kind: "image", brand: "", title: "Water: your plants?", idea: "Remind people to water their plants", video: true });
  const chat = await until("Claude", async () => { const c = (await api(`drafts/${id}`)).chat.findLast((x: any) => x.role === "claude"); return c && c.state !== "working" && c; }, 180_000);
  assert.equal(chat.state, "done", chat.detail ?? chat.error);
  const asked = JSON.parse(readFileSync(log, "utf8")); assert.ok(asked.rules > 20_000 && !existsSync(asked.file)); assert.ok(asked.args.join(" ").length < 30_000); say("Claude gets its instructions");
  const steps = chat.steps.map((s: any) => s.label); assert.ok(steps.some((l: string) => /how design 1 turned out/.test(l)), steps.join(" | "));
  assert.match(readFileSync(join(data, "reels", id, "preview/option-1.txt"), "utf8"), /\S/); assert.ok(readdirSync(join(data, "reels", id, "preview")).some((f) => /^seen-.*\.jpg$/.test(f))); say("the design is drawn, checked and looked at");
  await w.js(`location.hash = ${JSON.stringify(id)}; location.reload()`); await nap(4000); await w.shot("2-project");
  assert.equal(await w.js("document.querySelectorAll('.stage > header').length"), 1);
  if (process.platform === "win32") execFileSync("powershell.exe", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $p=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($p).CopyFromScreen(0,0,0,0,$p.Size); $p.Save($env:TO)"], { env: { ...process.env, TO: join(shots, "3-screen.png") } });
  const at = Date.now(); await api(`drafts/${id}/film`, { option: "option-1", size: "story" });
  const films = readdirSync(join(data, "Exports"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".mp4")); assert.equal(films.length, 1, "one film");
  const film = join(data, "Exports", films[0]), ffprobe = join(built ? join(dirname(built), process.platform === "darwin" ? "../Resources/app" : "resources/app") : root, "server/bin", process.platform === "win32" ? "ffprobe.exe" : "ffprobe"), info = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", film], { encoding: "utf8" }));
  assert.deepEqual(info.streams.map((s: any) => s.codec_name).sort(), ["aac", "h264"]); assert.deepEqual([info.streams.find((s: any) => s.width).width, info.streams.find((s: any) => s.width).height], [1080, 1920]);
  say(`a video of ${Number(info.format.duration).toFixed(1)} s is exported in ${Math.round((Date.now() - at) / 1000)} s: ${films[0]}`);
  app.kill();
  await (async () => { for (let i = 0; i < 40; i++) { if (!(await fetch(`${home}/api/state`).catch(() => null))) return; await nap(250); } throw new Error("The server stays behind when the app is gone"); })(); say("nothing stays behind");
  console.log(`Pictures: ${shots}`);
} catch (e) { console.error(`✖ ${e.stack}`); process.exitCode = 1; } finally { app.kill(); setTimeout(() => process.exit(), 3000).unref(); }
