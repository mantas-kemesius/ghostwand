// npm run dev: on a Mac, makes release/Ghostwand.app run straight from this folder, and opens it. After that its icon is enough.
// On Windows and Linux it starts Electron from this folder.
// The app is only a shell: every start and every save uses the files here, with your own projects.
//   web/       the page updates in place (styles without a reload)
//   server/, shared/   the local server restarts, once Claude is idle
//   desktop/main.ts   the app relaunches
import { packager } from "@electron/packager";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (process.platform !== "darwin") {
  const child = spawn(createRequire(import.meta.url)("electron"), [join(dirname(fileURLToPath(import.meta.url)), "..")], { stdio: "inherit", env: { ...process.env, GHOSTWAND_DEV: "1" } });
  process.exit(await new Promise((r) => child.on("close", (code) => r(code ?? 1))));
}

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.env.GHOSTWAND_OUT ?? join(root, "release"), app = join(out, "Ghostwand.app");
const inside = join(app, "Contents/Resources/app"), read = (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
const electron = JSON.parse(read(join(root, "node_modules/electron/package.json"))).version;
const main = `// Runs Ghostwand from its source folder. Made by desktop/dev.ts.
import { app, dialog } from "electron";
process.env.GHOSTWAND_DEV = "1";
import(${JSON.stringify(pathToFileURL(join(root, "desktop/main.ts")).href)}).catch((e) => app.whenReady().then(() => { dialog.showErrorBox("Ghostwand could not start from its source", e.stack ?? String(e)); app.exit(1); }));
`, pack = JSON.stringify({ name: "ghostwand", productName: "Ghostwand", version: "0.1.0", type: "module", main: "live.ts", electron });

const running = () => { try { return execFileSync("pgrep", ["-f", `^${join(app, "Contents/MacOS/Ghostwand")}`]).length > 0; } catch { return false; } };
if (read(join(inside, "live.ts")) !== main || read(join(inside, "package.json")) !== pack) {
  if (running()) { console.error("Ghostwand is open. Quit it first (Cmd+Q), then run this again."); process.exit(1); }
  const from = mkdtempSync(join(tmpdir(), "ghostwand-live-")), made = join(from, "out");
  writeFileSync(join(from, "package.json"), pack);
  writeFileSync(join(from, "live.ts"), main);
  const [built] = await packager({
    dir: from, out: made, platform: "darwin", arch: process.arch as "arm64" | "x64", name: "Ghostwand", appBundleId: "local.ghostwand.app", electronVersion: electron, appVersion: "0.1.0",
    icon: join(root, "desktop/icon.icns"), asar: false, prune: false, quiet: true, darwinDarkModeSupport: true, appCategoryType: "public.app-category.video", ignore: (p) => p.startsWith("/out"),
    extendInfo: { NSDownloadsFolderUsageDescription: "Ghostwand saves the images and videos you export in Downloads." },
  });
  // A packaged copy that was here before is moved to where packages go now, not lost.
  if (existsSync(app)) {
    if (existsSync(join(inside, "live.ts"))) rmSync(app, { recursive: true, force: true });
    else { const share = join(out, "share"), to = join(share, "Ghostwand.app"); mkdirSync(share, { recursive: true }); renameSync(app, existsSync(to) ? join(share, `Ghostwand ${Date.now()}.app`) : to); }
  }
  mkdirSync(out, { recursive: true });
  execFileSync("ditto", [join(built, "Ghostwand.app"), app]);
  rmSync(from, { recursive: true, force: true });
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "ignore" });
}
if (!process.argv.includes("--no-open")) execFileSync("open", [app]);
console.log(`${app}\nIt runs from ${root} and updates itself when you save.`);
