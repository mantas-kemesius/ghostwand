// Products and what Claude may use for them: data/.brands/<id>/{brand.json, pictures}.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

import { DATA } from "./config.ts";
import { swap } from "./system.ts";
import type { Brand, Opinion } from "../shared/types.ts";

export type Voice = { voice: string; name: string; stability?: number; style?: number; speed?: number };

const ROOT = join(DATA, ".brands"), ID = /^[a-z0-9][a-z0-9-]*$/;
const bad = (m: string, status = 400) => Object.assign(new Error(m), { status });
export const PIC = /^[\w][\w. -]*\.(png|jpe?g|webp|svg)$/i;
/** 3D files a person adds, and objects kept from an earlier design. */
export const MODEL = /^[\w][\w. -]*\.(glb|3d\.json)$/i;
/** Things Claude drew in HTML or SVG, saved from a design. */
export const DRAWING = /^[\w][\w. -]*\.2d\.html$/i;
export const dir = (id: string) => { if (!ID.test(id ?? "")) throw bad("Bad product name"); return join(ROOT, id); };
const opinions = (d: string): Opinion[] => { try { return JSON.parse(readFileSync(join(d, "taste.json"), "utf8")); } catch { return []; } };
const pics = (d: string) => (existsSync(d) ? readdirSync(d).filter((f) => PIC.test(f)).sort() : []);
export function get(id: string): Brand {
  const d = dir(id), p = join(d, "brand.json");
  if (!existsSync(p)) throw bad("No such product", 404);
  return { ...JSON.parse(readFileSync(p, "utf8")), id, pictures: readdirSync(d).filter((f) => PIC.test(f)).sort(), models: readdirSync(d).filter((f) => MODEL.test(f)).sort(), drawings: readdirSync(d).filter((f) => DRAWING.test(f)).sort(), inspiration: pics(join(d, "inspiration")), taste: opinions(d), voice: voice(id)?.name ?? "" };
}
/** The studio voice this product speaks with, and how. Chosen in the chat. */
export const voice = (id: string): Voice | null => { try { return JSON.parse(readFileSync(join(dir(id), "voice.json"), "utf8")); } catch { return null; } };
export const setVoice = (id: string, v: Voice) => { get(id); writeFileSync(join(dir(id), "voice.json"), JSON.stringify(v)); };
/** The products folder is there, even if every product in it was deleted. */
export const started = () => existsSync(ROOT);
export const list = () => (existsSync(ROOT) ? readdirSync(ROOT).filter((f) => ID.test(f) && existsSync(join(ROOT, f, "brand.json"))).map(get) : []);
/** For people who have no product, or just want to try: a product like any other, made when first used. */
export function none() {
  const id = "no-product";
  return existsSync(join(dir(id), "brand.json")) ? get(id) : save(id, { name: "No product", about: "Not about a product. Go only by what the user says.", colors: [] });
}
/** Size of a picture, and whether its background can be see-through. Null when it does not say. */
export function shape(b: Buffer) {
  if (b.subarray(0, 4).toString("hex") === "89504e47") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), clear: b[25] === 4 || b[25] === 6 || b.subarray(0, 4096).includes("tRNS") };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(12, 16).toString("latin1") === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1, clear: !!(b[20] & 16) };
  const svg = /<svg\b[^>]*>/i.exec(b.subarray(0, 6000).toString())?.[0];
  if (!svg) return null;
  const v = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg), n = (k: string) => Number(new RegExp(`\\s${k}\\s*=\\s*["']([\\d.]+)`, "i").exec(svg)?.[1]);
  const w = Number(v?.[1]) || n("width"), h = Number(v?.[2]) || n("height");
  return w && h ? { w, h, clear: true } : null;
}
/** The logo that can stand where the name would: wide enough to be the written name, with nothing behind it. */
export function wordmark(id: string) {
  return get(id).pictures.filter((f) => /logo|wordmark|brand/i.test(f) && !/icon|symbol|favicon/i.test(f)).find((f) => { try { const s = shape(readFileSync(join(dir(id), f))); return !!s && s.clear && s.w / s.h >= 1.6 && s.w / s.h < 12 && s.h >= 40; } catch { return false; } }) ?? "";
}
const text = (v: unknown, max: number) => String(v ?? "").slice(0, max);
export function save(id: string, b: Partial<Record<keyof Brand, unknown>>) {
  const name = text(b.name, 60).trim();
  if (!name) throw bad("Give the product a name");
  if (!id) {
    const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "product";
    id = base;
    for (let k = 2; existsSync(join(ROOT, id)); k++) id = `${base}-${k}`;
  }
  mkdirSync(dir(id), { recursive: true });
  const p = join(dir(id), "brand.json");
  const colors = (Array.isArray(b.colors) ? b.colors : []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8);
  writeFileSync(`${p}.tmp`, JSON.stringify({ name, about: text(b.about, 2000), claims: text(b.claims, 4000), avoid: text(b.avoid, 4000), style: text(b.style, 2000), colors, link: text(b.link, 500), audience: text(b.audience, 1500), plan: text(b.plan, 4000), accounts: text(b.accounts, 1500), ideas: (Array.isArray(b.ideas) ? b.ideas : []).slice(0, 6).map((x) => text(x, 200)).filter(Boolean) }, null, 2) + "\n");
  swap(`${p}.tmp`, p);
  return get(id);
}
/** @param inspiration an ad by someone else, to learn from; never shown in a design */
export function addPicture(id: string, name: string, bytes: Buffer, inspiration = false) {
  get(id);
  const to = inspiration ? join(dir(id), "inspiration") : dir(id);
  mkdirSync(to, { recursive: true });
  const glb = !inspiration && bytes.subarray(0, 4).toString("latin1") === "glTF";
  if (/\.(gltf|obj|fbx|stl|usdz|blend|step|stp)$/i.test(name) || (/\.glb$/i.test(name) && !glb)) throw bad("Save the 3D object as a .glb file. Blender and most 3D tools can export it.");
  const ext = extname(name).toLowerCase(), clean = name.slice(0, name.length - ext.length).replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "picture";
  if (!PIC.test(`${clean}${ext}`) && !(glb && ext === ".glb")) throw bad("Use a PNG, JPG, WebP or SVG picture, or a .glb 3D object");
  let file = `${clean}${ext}`;
  for (let k = 2; existsSync(join(to, file)); k++) file = `${clean}-${k}${ext}`;
  writeFileSync(join(to, file), bytes);
  return get(id);
}
export function removePicture(id: string, name: string, inspiration = false) { if (!get(id)[inspiration ? "inspiration" : MODEL.test(name) ? "models" : DRAWING.test(name) ? "drawings" : "pictures"].includes(name)) throw bad("No such picture", 404); unlinkSync(join(dir(id), inspiration ? "inspiration" : "", name)); return get(id); }
/** Only for a product no project was made with; the caller checks. */
export function remove(id: string) { get(id); rmSync(dir(id), { recursive: true, force: true }); }
/** Keeps a 3D object Claude made, so the next design can use the same one. */
export function addObject(id: string, name: unknown, object: any) {
  const text = JSON.stringify({ parts: Array.isArray(object?.parts) ? object.parts : [] });
  if (text.length < 20 || text.length > 2e6) throw bad("That object cannot be kept");
  return keep(id, name, ".3d.json", text);
}
/** Keeps a drawing Claude made: one element that brings its own styles. */
export function addDrawing(id: string, name: unknown, html: unknown) {
  const text = String(html ?? "").trim();
  if (!/^<[a-z][^>]*\sdata-asset=/i.test(text) || /<(script|iframe|object|embed|link)\b|\son\w+\s*=/i.test(text) || text.length > 2e6) throw bad("That drawing cannot be saved");
  return keep(id, name, ".2d.html", text);
}
function keep(id: string, name: unknown, end: string, text: string) {
  const { models, drawings } = get(id), have = [...models, ...drawings], clean = String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "object";
  let file = clean + end;
  for (let k = 2; have.includes(file); k++) file = `${clean}-${k}${end}`;
  writeFileSync(join(dir(id), file), text);
  return get(id);
}
