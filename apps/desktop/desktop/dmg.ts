// The window people see when they open Ghostwand.dmg: drag the app onto Applications. The picture behind it is dmg.png, and dmg@2x.png for sharp screens.
import { Arch, Platform, build } from "electron-builder";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** @param app the finished, signed Ghostwand.app, which goes in as it is */
export async function makeDmg(app: string, dmg: string, version: string) {
  const work = mkdtempSync(join(dirname(dmg), "dmg-"));
  try {
    await build({
      projectDir: root, prepackaged: app, publish: "never", targets: Platform.MAC.createTarget(["dmg"], Arch.arm64),
      config: {
        productName: "Ghostwand", artifactName: "Ghostwand.${ext}", directories: { output: work, buildResources: join(root, "desktop") }, npmRebuild: false,
        dmg: {
          // Finder remembers the picture by this name, so every version has its own.
          title: `Ghostwand ${version}`, background: join(root, "desktop/dmg.png"), icon: join(root, "desktop/icon.icns"), iconSize: 112, iconTextSize: 13, writeUpdateInfo: false,
          // The title bar takes 32 of the height: the lowest part of the picture is not seen.
          window: { width: 600, height: 400 }, contents: [{ x: 160, y: 186, type: "file" }, { x: 440, y: 186, type: "link", path: "/Applications" }],
        },
      },
    });
    rmSync(dmg, { force: true });
    renameSync(join(work, "Ghostwand.dmg"), dmg);
  } finally { rmSync(work, { recursive: true, force: true }); }
}
