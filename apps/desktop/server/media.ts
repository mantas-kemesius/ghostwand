// The programs that come along: ffmpeg for pictures and sound, and on a Mac a small helper that hears when each word is said.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { APP, DATA } from "./config.ts";
import { MAC } from "./system.ts";
import type { ExecFileOptions } from "node:child_process";

export const run = (cmd: string, args: string[], opts: ExecFileOptions = {}) => new Promise<string>((ok, no) => execFile(cmd, args, { maxBuffer: 5e7, windowsHide: true, ...opts, encoding: "utf8" }, (e, out, err) => {
  if (!e) return ok(out);
  if (e.code === "ENOENT" && /^ff/.test(cmd)) return no(new Error("A part of Ghostwand that reads videos is missing. Install the app again."));
  no(new Error((/Error: (.+)/.exec(err)?.[1] ?? err.trim().split("\n").pop()) || e.message));
}));

export const probe = async (f: string) => JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", f]));

/** A smaller JPEG of a picture, at most `most` pixels on its longer side. */
export const shrink = (from: string, to: string, most: number) => run("ffmpeg", ["-v", "error", "-y", "-i", from, "-vf", `scale=w='min(${most},iw)':h='min(${most},ih)':force_original_aspect_ratio=decrease`, "-frames:v", "1", "-update", "1", "-q:v", "3", to]);

/** The native helper. The packaged app carries it; from source it is built once and again when it changes. */
let building: Promise<string> | null;
export function ears(...args: string[]) {
  if (!MAC) return Promise.reject(new Error("Hearing when words are said works only on a Mac so far"));
  const src = join(APP, "native/ears.swift"), ready = join(APP, "server/bin/ears");
  building ??= (async () => {
    if (!existsSync(src) || (existsSync(ready) && statSync(ready).mtimeMs >= statSync(src).mtimeMs)) return ready;
    mkdirSync(join(DATA, ".bin"), { recursive: true });
    const own = join(DATA, ".bin/ears");
    if (!existsSync(own) || statSync(own).mtimeMs < statSync(src).mtimeMs) await run("swiftc", ["-O", "-parse-as-library", src, "-o", own]);
    return own;
  })().catch((e) => { building = null; throw e; });
  return building.then((bin) => run(bin, args));
}
