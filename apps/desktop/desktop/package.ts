// For giving it to others: builds what people download, in release/share. `npm run package` for the computer it runs on.
//   Mac      Ghostwand.dmg to install it from, Ghostwand-mac-arm64.zip that updates an installed one
//   Windows  Ghostwand-windows-x64.exe, an installer that also updates, and latest.yml, which says what is in it
//   Linux    Ghostwand-linux-x64.deb and .AppImage, and latest-linux.yml
// Mac: signed with the identity in GHOSTWAND_SIGN, or a "Developer ID Application" certificate in the keychain. With APPLE_API_KEY (the .p8 file),
// APPLE_API_KEY_ID and APPLE_API_ISSUER Apple also checks it, so it opens without a warning. With no certificate it is made for this Mac only.
// Windows: signed with the certificate in WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD, if there is one. Without, Windows warns before it installs.
// `node desktop/package.ts win32 x64` builds for another system, once its parts are there: npm install --os=win32 --cpu=x64
import { packager } from "@electron/packager";
import type { OfficialArch, OfficialPlatform, Options } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { getFfmpeg } from "./ffmpeg.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), out = process.env.GHOSTWAND_OUT ?? join(root, "release/share"), env = process.env;
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
const { site, description } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")), ID = "com.mantaskemesius.ghostwand";
const stop = (why: string) => { console.error(`Not built: ${why}`); process.exit(1); };
// A release that nobody can open, or that never hears of the next one, is worse than none.
if (env.GHOSTWAND_RELEASE && !site) stop('"site" in package.json is empty.');
if (!existsSync(join(root, `node_modules/@esbuild/${platform}-${arch}`))) stop(`the parts for ${platform} ${arch} are not here. Run: npm install --os=${platform} --cpu=${arch}`);

const common: Options & { ignore: (p: string) => boolean } = {
  dir: root, out: join(out, "build"), overwrite: true, platform: platform as OfficialPlatform, arch: arch as OfficialArch, name: "Ghostwand", asar: false, prune: true, quiet: true,
  // Only what runs: no drafts, tests or earlier builds.
  ignore: (p: string) => p !== "" && !/^\/(package\.json|LICENSE|THIRD-PARTY\.md|node_modules(\/|$)|desktop$|desktop\/((main|update)\.ts|icon\.png)$|server(\/|$)|shared(\/|$)|web(\/|$))/.test(p),
};
mkdirSync(out, { recursive: true });
if (platform === "darwin") await forMac(); else await forOthers();

async function forMac() {
  const identity = env.GHOSTWAND_SIGN || /"(Developer ID Application: .+)"/.exec(execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" }))?.[1];
  const notarize = identity && env.APPLE_API_KEY && { appleApiKey: env.APPLE_API_KEY, appleApiKeyId: env.APPLE_API_KEY_ID ?? "", appleApiIssuer: env.APPLE_API_ISSUER ?? "" };
  if (env.GHOSTWAND_RELEASE && !notarize) stop([!identity && "no Developer ID certificate", "no Apple API key"].filter(Boolean).join(", "));
  // The native helper goes along, so the app needs no developer tools.
  mkdirSync(join(root, "server/bin"), { recursive: true });
  run("swiftc", "-O", "-parse-as-library", join(root, "native/ears.swift"), "-o", join(root, "server/bin/ears"));
  await getFfmpeg();
  const [built] = await packager({
    ...common, appBundleId: ID, icon: join(root, "desktop/icon.icns"), darwinDarkModeSupport: true, appCategoryType: "public.app-category.video",
    extendInfo: { NSDownloadsFolderUsageDescription: "Ghostwand saves the images and videos you export in Downloads." },
    ...(identity && { osxSign: { identity, continueOnError: false } }), ...(notarize && { osxNotarize: notarize }),
  });
  const app = join(out, "Ghostwand.app"), dmg = join(out, "Ghostwand.dmg"), zip = join(out, `Ghostwand-mac-${arch}.zip`);
  rmSync(app, { recursive: true, force: true });
  run("ditto", join(built, "Ghostwand.app"), app);
  rmSync(join(out, "build"), { recursive: true, force: true });
  if (!identity) run("codesign", "--force", "--deep", "--sign", "-", app);
  run("codesign", "--verify", "--deep", "--strict", app);
  const stage = mkdtempSync(join(tmpdir(), "ghostwand-dmg-"));
  run("ditto", app, join(stage, "Ghostwand.app"));
  symlinkSync("/Applications", join(stage, "Applications"));
  run("hdiutil", "create", "-volname", "Ghostwand", "-srcfolder", stage, "-ov", "-format", "UDZO", dmg);
  rmSync(stage, { recursive: true, force: true });
  rmSync(zip, { force: true });
  run("ditto", "-c", "-k", "--keepParent", app, zip);
  console.log([app, dmg, zip].join("\n"));
  console.log(notarize ? "Signed, and checked by Apple." : identity ? `Signed by ${identity}, not checked by Apple: other Macs will warn.` : "Not signed: for this Mac only. It cannot update itself.");
}

async function forOthers() {
  const windows = platform === "win32", extra = mkdtempSync(join(tmpdir(), "ghostwand-extra-")), feed = { provider: "generic" as const, url: `${site || "https://example.invalid"}/api/update/files` };
  // electron-updater reads here where it may keep what it downloads.
  writeFileSync(join(extra, "app-update.yml"), `provider: generic\nurl: ${feed.url}\nupdaterCacheDirName: ghostwand-updater\n`);
  await getFfmpeg(platform as NodeJS.Platform, arch, join(extra, "bin"));
  const [built] = await packager({
    ...common, ignore: (p: string) => /^\/server\/bin/.test(p) || common.ignore(p), ...(windows && { icon: join(root, "desktop/icon.ico"), win32metadata: { CompanyName: "Ghostwand", FileDescription: "Ghostwand" } }), ...(!windows && { executableName: "ghostwand" }),
    extraResource: [join(extra, "app-update.yml")],
    afterCopy: [({ buildPath }) => cpSync(join(extra, "bin"), join(buildPath, "server/bin"), { recursive: true })],
  });
  chmodSync(built, 0o755); // made for this user only, and it would be installed like that
  const { Platform, Arch, build } = await import("electron-builder"), name = `Ghostwand-${windows ? "windows" : "linux"}-${arch}`, work = join(out, "installers");
  await build({
    projectDir: root, prepackaged: built, publish: "never", targets: (windows ? Platform.WINDOWS : Platform.LINUX).createTarget(windows ? ["nsis"] : ["AppImage", "deb"], Arch[arch as "x64" | "arm64"]),
    config: {
      appId: ID, productName: "Ghostwand", artifactName: `${name}.\${ext}`, extraMetadata: { homepage: site || "https://github.com/mantas-kemesius/ghostwand" }, directories: { output: work, buildResources: join(root, "desktop") }, publish: feed, npmRebuild: false,
      toolsets: { appimage: "1.0.3" }, // the usual one needs a library that today's Ubuntu does not have
      win: { icon: join(root, "desktop/icon.ico") }, nsis: { oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, differentialPackage: false },
      linux: { executableName: "ghostwand", syncDesktopName: true, icon: join(root, "desktop/icon.png"), category: "AudioVideo", synopsis: "Short videos by talking to Claude", description, maintainer: "Ghostwand", vendor: "Ghostwand" },
      deb: { packageName: "ghostwand", recommends: ["espeak-ng"] },
    },
  });
  const made = windows ? [`${name}.exe`, "latest.yml"] : [`${name}.AppImage`, `${name}.deb`, arch === "x64" ? "latest-linux.yml" : `latest-linux-${arch}.yml`];
  for (const f of made) { rmSync(join(out, f), { force: true }); renameSync(join(work, f), join(out, f)); }
  for (const d of [work, join(out, "build"), extra]) rmSync(d, { recursive: true, force: true });
  console.log(made.map((f) => join(out, f)).join("\n"));
  if (windows) console.log(env.WIN_CSC_LINK || env.CSC_LINK ? "Signed." : "Not signed: Windows warns before it installs.");
}
