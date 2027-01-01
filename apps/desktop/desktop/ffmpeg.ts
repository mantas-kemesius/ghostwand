// Fetches ffmpeg and ffprobe into server/bin, so nobody has to install them. Fixed versions, checked before they are ever run.
// Runs after `npm install` and before packaging; does nothing once they are there.
// The licence is in server/ffmpeg-LICENSE.txt. Another build must also be free to pass on: no --enable-nonfree.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { unzip } from "./unzip.ts";

const MR = "https://ffmpeg.martin-riedl.de/download/", WIN = ["https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip", "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"];
// Not Martin Riedl's for Linux: those are made with --enable-nonfree. Of BtbN's, the last one of a month stays online.
const LINUX = (arch: string, sha: string) => [`https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-12-31-12-43/ffmpeg-n9.1-70-g8012bd6348-linux${arch}-gpl-9.1.tar.xz`, sha];
const FROM: Record<string, Record<string, string[]>> = {
  "darwin-arm64": { ffmpeg: [`${MR}macos/arm64/1795207104_9.1/ffmpeg.zip`, "1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1"], ffprobe: [`${MR}macos/arm64/1795207104_9.1/ffprobe.zip`, "6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd"] },
  "darwin-x64": { ffmpeg: [`${MR}macos/amd64/1795212433_9.1/ffmpeg.zip`, "35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e"], ffprobe: [`${MR}macos/amd64/1795212433_9.1/ffprobe.zip`, "41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad"] },
  "linux-x64": { ffmpeg: LINUX("64", "ccf33a202987e869a76ae369baf12e5d98d4f585086f460f8980ce51e51e9943"), ffprobe: LINUX("64", "ccf33a202987e869a76ae369baf12e5d98d4f585086f460f8980ce51e51e9943") },
  "linux-arm64": { ffmpeg: LINUX("arm64", "90db90eeb38bb8b73bf41649ad4fa115882515e9ae2a7901d6bb6c32da9fdf27"), ffprobe: LINUX("arm64", "90db90eeb38bb8b73bf41649ad4fa115882515e9ae2a7901d6bb6c32da9fdf27") },
  "win32-x64": { "ffmpeg.exe": WIN, "ffprobe.exe": WIN },
};
FROM["win32-arm64"] = FROM["win32-x64"]; // Windows on ARM runs them too

/** Linux has tar, and a .tar.xz. */
function untar(pack: Buffer, file: string) {
  const d = mkdtempSync(join(tmpdir(), "ghostwand-ffmpeg-"));
  try { writeFileSync(join(d, "a.tar.xz"), pack); execFileSync("tar", ["-xf", "a.tar.xz", file], { cwd: d }); return readFileSync(join(d, file)); } finally { rmSync(d, { recursive: true, force: true }); }
}
/** @param bin where they go, when it is not for this computer */
export async function getFfmpeg(platform = process.platform, arch: string = process.arch, bin = join(dirname(fileURLToPath(import.meta.url)), "../server/bin")) {
  const files = FROM[`${platform}-${arch}`], got: Map<string, Promise<Buffer>> = new Map();
  if (!files) throw new Error(`there is none for ${platform} ${arch}, install it yourself`);
  mkdirSync(bin, { recursive: true });
  const fetched = (url: string, sha: string, name: string) => {
    const had = got.get(url) ?? (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${name} could not be downloaded (${res.status})`);
      const zip = Buffer.from(await res.arrayBuffer());
      if (createHash("sha256").update(zip).digest("hex") !== sha) throw new Error(`${name} is not the file expected, so it was not kept`);
      return zip;
    })();
    got.set(url, had);
    return had;
  };
  await Promise.all(Object.entries(files).map(async ([name, [url, sha]]) => {
    const to = join(bin, name), note = join(bin, `.${name}`);
    if (existsSync(to) && existsSync(note) && readFileSync(note, "utf8") === sha) return;
    const zip = await fetched(url, sha, name);
    const program = url.endsWith(".zip") ? unzip(zip, name) : untar(zip, `${basename(url, ".tar.xz")}/bin/${name}`);
    if (program.includes("--enable-nonfree")) throw new Error(`${name} is a build nobody may pass on`);
    writeFileSync(`${to}.part`, program);
    chmodSync(`${to}.part`, 0o755);
    renameSync(`${to}.part`, to);
    writeFileSync(note, sha);
  }));
}
// Offline is no reason to fail an install: one from the PATH works too.
if (process.argv[1] === fileURLToPath(import.meta.url)) await getFfmpeg().then(() => console.log("ffmpeg: ready"), (e) => console.log(`ffmpeg: ${e.message}. Ghostwand uses the one on this computer, if there is one.`));
