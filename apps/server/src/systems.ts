import type { Release } from "./releases.ts";

export type System = "mac" | "windows" | "linux";
/** The files each system needs. A release counts only when they are all there: one may still be uploading. The names are made in apps/desktop/desktop/package.ts. */
const FILES: Record<System, string[]> = {
  mac: ["Ghostwand.dmg", "Ghostwand-mac-arm64.zip"],
  windows: ["Ghostwand-windows-x64.exe", "latest.yml"],
  linux: ["Ghostwand-linux-x64.deb", "Ghostwand-linux-x64.AppImage", "latest-linux.yml"],
};
const SYSTEMS = Object.keys(FILES) as System[];
const complete = (r: Release, system: System) => FILES[system].every((f) => r.files[f]);
export const newest = (list: Release[], system: System) => list.find((r) => complete(r, system));
/** The systems a release is finished for. */
export const systemsOf = (r: Release) => SYSTEMS.filter((s) => complete(r, s));
/** Which system a file is for, when it is one of ours. */
export const systemOf = (file: string) => SYSTEMS.find((s) => FILES[s].includes(file));
/** What a browser says it runs on. Phones and tablets get nothing: there is no app for them. */
export function guess(agent: string): System | null {
  if (/Android|iPhone|iPad|iPod|CrOS/.test(agent)) return null;
  return /Windows/.test(agent) ? "windows" : /Macintosh/.test(agent) ? "mac" : /Linux|X11/.test(agent) ? "linux" : null;
}
