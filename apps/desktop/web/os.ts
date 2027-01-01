/** Words and keys that differ per system. */
const ua = navigator.userAgent;
export const OS = /Macintosh/.test(ua) ? "mac" : /Windows/.test(ua) ? "windows" : "linux";
export const keys = (key: string | number, shift = false) => (OS === "mac" ? `${shift ? "⇧" : ""}⌘${key}` : `Ctrl+${shift ? "Shift+" : ""}${key}`);
export const FOLDER = { mac: "Show in Finder", windows: "Show in File Explorer", linux: "Show in folder" }[OS];
export const TERMINAL = { mac: "Open Terminal", windows: "Open PowerShell", linux: "Open a terminal" }[OS];
