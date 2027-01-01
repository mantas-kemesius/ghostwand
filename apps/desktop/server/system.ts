// Everything that differs between Mac, Windows and Linux in the server, in one place.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { ChildProcessWithoutNullStreams, ExecFileException, ExecFileOptions, SpawnOptions } from "node:child_process";

export const MAC = process.platform === "darwin", WINDOWS = process.platform === "win32";

/** Where apps keep their data, and Electron this one's. */
export const appData = (platform = process.platform, env = process.env, home = homedir()) =>
  join(platform === "darwin" ? join(home, "Library/Application Support") : platform === "win32" ? env.APPDATA ?? join(home, "AppData/Roaming") : env.XDG_CONFIG_HOME || join(home, ".config"), "Ghostwand");

// ---- Claude Code ----
/**
 * How to start the user's `claude`. On Windows npm puts a claude.cmd on the PATH, which only a shell can start, and no shell should
 * ever read what people write here; the real program lies next to it. A script is run by the Node this app brings along.
 * @returns {{cmd: string, first: string[], env?: object}}
 */
export function claudeAt(env = process.env, windows = WINDOWS): { cmd: string; first: string[]; env?: Record<string, string> } {
  const how = (p: string) => (/\.[cm]?[jt]s$/.test(p) ? { cmd: process.execPath, first: [p], env: { ELECTRON_RUN_AS_NODE: "1" } } : { cmd: p, first: [] });
  if (env.CLAUDE_BIN) return how(env.CLAUDE_BIN);
  if (windows) for (const d of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    if (existsSync(join(d, "claude.exe"))) return how(join(d, "claude.exe"));
    const pack = join(d, "node_modules/@anthropic-ai/claude-code");
    if (!existsSync(join(d, "claude.cmd"))) continue;
    try { const { bin } = JSON.parse(readFileSync(join(pack, "package.json"), "utf8")), p = join(pack, typeof bin === "string" ? bin : bin.claude); if (existsSync(p)) return how(p); } catch { /* another kind of claude.cmd: look further */ }
  }
  return how("claude");
}
/** Starts it. Without windowsHide a black window would flash up on Windows. */
export function startClaude(args: string[], opts: SpawnOptions): ChildProcessWithoutNullStreams { const { cmd, first, env } = claudeAt(); return spawn(cmd, [...first, ...args], { windowsHide: true, ...opts, env: { ...opts.env, ...env } }) as ChildProcessWithoutNullStreams; }
export function askClaude(args: string[], opts: ExecFileOptions, done: (e: ExecFileException | null, out: string) => void) { const { cmd, first, env } = claudeAt(); return execFile(cmd, [...first, ...args], { windowsHide: true, ...opts, encoding: "utf8", env: { ...opts.env, ...env } }, done); }
/** Long text for Claude goes in a file: Windows allows no more than 32,767 characters on a command line. */
export function textFile(text: string) {
  const d = mkdtempSync(join(tmpdir(), "ghostwand-")), path = join(d, "instructions.md");
  writeFileSync(path, text, { mode: 0o600 });
  return { path, done: () => rmSync(d, { recursive: true, force: true }) };
}
/** A full path as Claude Code writes it in its permission rules: C:\Users\me is /c/Users/me there. */
export const rulePath = (p: string, windows = WINDOWS) => (windows ? p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replaceAll("\\", "/") : p);
/** Paths are looked at with forward slashes everywhere. */
export const slashes = (p: unknown, windows = WINDOWS) => (windows ? String(p ?? "").replaceAll("\\", "/") : String(p ?? ""));

// ---- Files ----
const nap = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Puts a finished file in the place of the old one. Windows refuses while a virus scanner or a reader has it open, which passes. */
export function swap(from: string, to: string) {
  for (let k = 0; ; k++) try { return renameSync(from, to); } catch (e) { if (!WINDOWS || k > 12 || !/^(EPERM|EACCES|EBUSY)$/.test(e.code)) throw e; nap(10 + k * 15); }
}
/** Opens a file, or shows it in its folder. The app does it; a server on its own asks the system. */
export function show(file: string, inFolder = true) {
  if (process.send) return void process.send({ type: "show", file, inFolder });
  const [cmd, ...args] = MAC ? ["open", ...(inFolder ? ["-R"] : []), file] : WINDOWS ? ["explorer", inFolder ? dirname(file) : file] : ["xdg-open", inFolder ? dirname(file) : file];
  spawn(cmd, args, { stdio: "ignore" }).on("error", (e) => console.error("show:", e.message));
}
