// Projects on disk: data/<id>/{design/, design.json, meta.json, chat.json, versions/<n>.json, voice/, out/}.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { access, constants, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";

import { SIZES } from "../shared/sizes.ts";
import { DATA, EXPORTS } from "./config.ts";
import { swap, MAC } from "./system.ts";
import type { ImageDoc } from "../shared/diff-image.ts";
import type { ChatItem, Made, Meta, Size, Take } from "../shared/types.ts";

/** The project, or why it cannot be shown. */
type Looked = { reel: ImageDoc; error?: undefined } | { error: string; reel?: undefined };

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
/** Written whole or not at all, so a reader never sees half a file. */
const write = (p: string, v: unknown) => { writeFileSync(`${p}.tmp`, JSON.stringify(v, null, 2) + "\n"); swap(`${p}.tmp`, p); };
const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

export const ID = /^[a-z0-9][a-z0-9-]*$/;
export const dir = (id: string) => {
  if (!ID.test(id)) throw bad("Bad reel id");
  return join(DATA, id);
};
export const has = (id: string) => existsSync(join(dir(id), "meta.json"));
export const meta = (id: string): Meta => { if (!has(id)) throw bad("No such reel", 404); return read(join(dir(id), "meta.json")); };
export const setMeta = (id: string, patch: Partial<Meta>) => { const m = { ...meta(id), ...patch }; write(join(dir(id), "meta.json"), m); return m; };
export const chat = (id: string): ChatItem[] => read(join(dir(id), "chat.json"));
export const setChat = (id: string, items: ChatItem[]) => write(join(dir(id), "chat.json"), items);
export const voices = (id: string): Record<string, Take> => { const p = join(dir(id), "voice", "takes.json"); return existsSync(p) ? read(p) : {}; };

// An ad project keeps each option as a page Claude can edit: design/option-<n>.html, with the rest in design.json.
const OPTION = /^option-\d{1,3}$/;
const num = (s: string) => Number(s.slice(7));
export function checkImage(d: any): Looked {
  if (!d || !Array.isArray(d.options) || !Array.isArray(d.sizes)) return { error: "The design is incomplete" };
  if (!d.sizes.length || d.sizes.some((z: string) => !Object.hasOwn(SIZES, z))) return { error: "Pick at least one size" };
  for (const o of d.options) {
    if (!OPTION.test(o?.name ?? "")) return { error: "An option has a bad name" };
    if (typeof o.html !== "string" || !/<body[\s\S]*<\/body>/i.test(o.html)) return { error: `${o.name} is not a complete page` };
  }
  return { reel: { kind: "image", title: String(d.title ?? ""), brand: String(d.brand ?? ""), sizes: Object.keys(SIZES) as Size[], options: d.options.map(({ name, html }: { name: string; html: string }) => ({ name, html })) } };
}
/** The project as it is on disk now, or why it cannot be shown. */
export function look(id: string): Looked {
  const d = join(dir(id), "design");
  const options = existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".html") && OPTION.test(f.slice(0, -5))).map((f) => f.slice(0, -5)).sort((a, b) => num(a) - num(b)).map((name) => ({ name, html: readFileSync(join(d, `${name}.html`), "utf8") })) : [];
  return checkImage({ ...read(join(dir(id), "design.json")), options });
}
/** Remembers what was exported, by content: a later change shows as "changed since". */
export const mark = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
export function markExported(id: string, names: string[]) {
  const d = reel(id), exports = { ...meta(id).exports }, at = Date.now();
  for (const o of d.options) if (names.includes(o.name)) exports[o.name] = { at, mark: mark(o.html) };
  return setMeta(id, { exports });
}
/** 👍 and 👎 belong to what was seen: once a design changes, it can be judged again. */
export function marks(m: Meta) {
  if (!m.marks) return {};
  try { const d = reel(m.id); return Object.fromEntries(Object.entries(m.marks).filter(([k, x]) => { const o = d.options.find((y) => y.name === k); return o && mark(o.html) === x.mark; })); } catch { return {}; }
}
/** "same", "changed" or nothing, per design. */
export function exported(m: Meta) {
  if (!m.exports) return {};
  const out: Record<string, { at: number; state: "same" | "changed" }> = {};
  try { const d = reel(m.id); for (const [k, e] of Object.entries(m.exports)) { const now = d.options.find((o) => o.name === k)?.html; if (now !== undefined) out[k] = { at: e.at, state: mark(now) === e.mark ? "same" : "changed" }; } } catch { /* not readable right now */ }
  return out;
}
export const reel = (id: string): ImageDoc => { const c = look(id); if (!c.reel) throw bad(c.error); return c.reel; };
export function setReel(id: string, r: ImageDoc) {
  const { options, ...rest } = r, d = join(dir(id), "design");
  mkdirSync(d, { recursive: true });
  for (const o of options) { const p = join(d, `${o.name}.html`); writeFileSync(`${p}.tmp`, o.html); swap(`${p}.tmp`, p); }
  for (const f of readdirSync(d)) if (!options.some((o) => f === `${o.name}.html`)) rmSync(join(d, f), { force: true });
  write(join(dir(id), "design.json"), rest);
}
export const version = (id: string, n: number | string): ImageDoc => { const p = join(dir(id), "versions", `${Number(n)}.json`); if (!existsSync(p)) throw bad("No such version", 404); return read(p); };

/** Keeps the reel as it is now as a new version. */
export function snapshot(id: string, label: string, by: "you" | "claude") {
  const m = meta(id);
  const n = Math.max(0, ...m.versions.map((v) => v.n)) + 1;
  write(join(dir(id), "versions", `${n}.json`), reel(id));
  return setMeta(id, { current: n, updatedAt: Date.now(), versions: [...m.versions, { n, from: m.current, label: label.slice(0, 120), by, at: Date.now() }] });
}

// ---- Exports: Downloads › Ghostwand › <project>. The files are the user's: they stay when the project is deleted. ----
/** A title as a file name that Mac, Windows and Linux all accept. */
export const fileName = (t: unknown) => String(t).normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[.\s]+/, "").slice(0, 60).replace(/[.\s]+$/, "").replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, "$1 project") || "Project";
/** The project's own folder, made when it is first needed. Asked for before the work starts, as macOS may ask the user first. */
export async function exportDir(id: string) {
  try {
    await mkdir(EXPORTS, { recursive: true });
    let { folder, title } = meta(id);
    if (!folder) {
      const base = fileName(title), taken = new Set(list().map((m) => m.folder?.toLowerCase()));
      folder = base;
      for (let k = 2; taken.has(folder.toLowerCase()) || existsSync(join(EXPORTS, folder)); k++) folder = `${base} ${k}`;
      setMeta(id, { folder });
    }
    const d = join(EXPORTS, folder);
    await mkdir(d, { recursive: true });
    await access(d, constants.W_OK);
    return d;
  } catch (e) {
    if (e.code === "EPERM" || e.code === "EACCES") throw bad(`Ghostwand may not save in your Downloads folder. ${MAC ? "Allow it in System Settings, Privacy & Security, Files and Folders" : "Check that you may write there"}, then export again.`, 403);
    throw e;
  }
}
/** Remembered here, so opening a project never has to look into Downloads. Newest first. */
export const addMade = (id: string, files: { file: string; label?: string }[]) => setMeta(id, { made: [...files.map((f) => ({ ...f, at: Date.now() })).reverse(), ...(meta(id).made ?? []).filter((m) => !files.some((f) => f.file === m.file))].slice(0, 80) });
/** What was exported and is still where it was put. Versions before December 2026 kept it in the project, in out/. */
export function made(id: string): Made[] {
  const d = join(dir(id), "out"), old = existsSync(d) ? readdirSync(d, { recursive: true, encoding: "utf8" }).filter((f) => /\.(mp4|png)$/.test(f)).map((f) => ({ file: join(d, f), label: basename(f), at: statSync(join(d, f)).mtimeMs })).sort((a, b) => b.at - a.at) : [];
  return [...(meta(id).made ?? []), ...old];
}

export const list = () => {
  mkdirSync(DATA, { recursive: true });
  return readdirSync(DATA).filter((f) => ID.test(f) && has(f)).map(meta).filter((m) => m.kind === "image").sort((a, b) => b.updatedAt - a.updatedAt);
};

const newId = (text: string) => {
  const base = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "reel";
  let id = base;
  for (let k = 2; existsSync(join(DATA, id)); k++) id = `${base}-${k}`;
  return id;
};
export function createImage(brand: string, title: string, video = false) {
  title ||= "New ad";
  const id = newId(title), now = Date.now();
  mkdirSync(join(DATA, id, "versions"), { recursive: true });
  write(join(DATA, id, "chat.json"), []);
  write(join(DATA, id, "meta.json"), { id, kind: "image", video, brand, title, from: "", createdAt: now, updatedAt: now, current: 0, versions: [], session: null, model: "", saved: null });
  setReel(id, { kind: "image", title, brand, sizes: Object.keys(SIZES) as Size[], options: [] });
  return snapshot(id, "Started", "you");
}

export const remove = (id: string) => rmSync(dir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
