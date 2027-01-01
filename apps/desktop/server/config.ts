import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA = process.env.GHOSTWAND_DATA ?? join(APP, "data");
/** Where finished images and videos go: a place people look. */
export const EXPORTS = process.env.GHOSTWAND_EXPORTS ?? join(homedir(), "Downloads/Ghostwand");
export const PORT = Number(process.env.PORT ?? 4400);
export const need = createRequire(join(APP, "package.json"));
export const pkgDir = (name: string) => dirname(need.resolve(`${name}/package.json`));
// ffmpeg comes with the app (desktop/ffmpeg.ts) and goes before any other on this computer.
const own = join(APP, "server/bin");
if (!(process.env.PATH ?? "").split(delimiter).includes(own)) process.env.PATH = [own, process.env.PATH].filter(Boolean).join(delimiter);
