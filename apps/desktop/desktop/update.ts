// New versions of the app. The website says what is newest, and the page shows a banner when it is ready. On a Mac, macOS fetches it and
// checks that it is signed by the same people; on Windows and Linux electron-updater does. Only the version and the kind of computer are sent.
import { app, autoUpdater as mac, shell } from "electron";

import { newer } from "../shared/version.ts";
import type { AppUpdater } from "electron-updater";
import type { Update } from "../shared/types.ts";

type Found = { version: string; notes: string };

const EVERY = 4 * 3600_000;
/**
 * @param site where new versions are announced; without one the app never looks
 * @param tell called with { state: "ready" | "manual", version, notes, asks } once there is something to say. asks: it needs the user's password, so it never installs by itself
 * @returns {look, install}
 */
export function updates({ site, tell }: { site: string; tell: (u: Update) => void }) {
  let found: Found | null = null, ready = false, looking: Promise<Found | null> | null = null, other: AppUpdater | null = null, asks = false;
  const query = `version=${encodeURIComponent(app.getVersion())}&arch=${process.arch}&platform=${process.platform}`, feed = `${site}/api/update?${query}`;
  // A copy that cannot be replaced: on a Mac one without a proper signature or started from the disk image, on Linux one that is only unpacked. Then a person can still do it.
  const byHand = (why: string) => { console.error("update:", why); if (found && !ready) tell({ state: "manual", ...found }); };
  const isReady = () => { ready = true; if (found) tell({ state: "ready", ...found, asks }); };
  if (process.platform === "darwin") { mac.on("error", (e) => byHand(e.message)); mac.on("update-downloaded", isReady); }
  async function others() {
    if (other) return other;
    const { autoUpdater: u } = (await import("electron-updater")).default;
    asks = u.constructor.name !== "NsisUpdater" && u.constructor.name !== "AppImageUpdater"; // a .deb is installed by the system
    u.setFeedURL({ provider: "generic", url: `${site}/api/update/files` });
    Object.assign(u, { logger: null, autoDownload: true, autoInstallOnAppQuit: !asks, disableDifferentialDownload: true });
    u.on("error", (e) => byHand(e.message)); u.on("update-downloaded", isReady);
    return (other = u);
  }
  async function fetchIt() {
    if (process.platform === "darwin") { mac.setFeedURL({ url: feed }); mac.checkForUpdates(); return; }
    if (!(await (await others()).checkForUpdates())) byHand("this copy does not update itself");
  }
  async function check(): Promise<Found | null> {
    const r = await fetch(feed, { signal: AbortSignal.timeout(20_000) });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(`the website answered ${r.status}`);
    const { name, notes } = await r.json(), version = String(name ?? "").replace(/^v/, "");
    if (!newer(version, app.getVersion())) return null;
    if (found?.version === version) return found;
    found = { version, notes: String(notes ?? "").slice(0, 300) }; ready = false;
    fetchIt().catch((e) => byHand(e.message));
    return found;
  }
  const look = () => (looking ??= check().finally(() => { looking = null; }));
  if (site) { const quiet = () => look().catch((e) => console.error("update:", e.message)); setTimeout(quiet, 5000); setInterval(quiet, EVERY).unref(); }
  return { look, install() { if (!ready) { if (found) shell.openExternal(`${site}/download`); } else if (other) other.quitAndInstall(true, true); else mac.quitAndInstall(); } };
}
