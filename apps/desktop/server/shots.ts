// Pictures of designs, taken by the app's hidden window (desktop/main.ts), which this server asks over a private channel.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { SIZES } from "../shared/sizes.ts";
import * as store from "./store.ts";
import { swap } from "./system.ts";
import type { Fault, FilmAsk, Page, ShotAsk, Size, Study, StudyAsk, VisitAsk } from "../shared/types.ts";

/** A question for the app, before it has its number. */
type Asked = Omit<ShotAsk, "key"> | Omit<StudyAsk, "key"> | Omit<FilmAsk, "key"> | Omit<VisitAsk, "key">;
type Waiting = { resolve: (v: any) => void; reject: (e: Error) => void; progress?: (n: number) => void; timer: NodeJS.Timeout };

let n = 0, home = "";
const waiting = new Map<number, Waiting>();
export const setOrigin = (o: string) => (home = o);
export const origin = () => home;
process.on("message", (m: any) => {
  const w = waiting.get(m?.key);
  if (!w) return;
  if (m.type === "progress") return w.progress?.(m.progress);
  waiting.delete(m.key); clearTimeout(w.timer); if (m.error) w.reject(new Error(m.error)); else w.resolve(m.type === "visit" ? m.page : m.type === "film" || m.type === "study" ? m : { png: Buffer.from(m.png, "base64"), checks: m.checks }); });
const shot = (path: string, width: number, height: number, more: Partial<ShotAsk>) => toApp<{ png: Buffer; checks?: Fault[][] }>({ type: "shot", url: home + path, width, height, ...more }, 20_000, "Making the picture took too long");
/** Opens a public page in the hidden window and brings back its words, colors and pictures. */
/** @param look how many pictures of what a visitor sees to bring along */
export const visit = (url: string, look = 0) => toApp<Page>({ type: "visit", url, look }, 45_000, "That page took too long to open");
function toApp<T>(msg: Asked, ms: number, late: string, progress?: (n: number) => void): Promise<T> {
  const send = process.send?.bind(process);
  if (!send) return Promise.reject(new Error("This works only inside the Ghostwand app"));
  return new Promise<T>((resolve, reject) => {
    const key = ++n;
    waiting.set(key, { resolve, reject, progress, timer: setTimeout(() => { waiting.delete(key); reject(new Error(late)); }, ms) });
    send({ ...msg, key });
  });
}

/** Looks into one design: pictures of moments (null: the finished one), or how much moves. Always says how long it is. */
export const study = (id: string, option: string, size: Size, { times = [], area, was, motion }: { times?: (number | null)[]; area?: number[] | null; was?: boolean; motion?: boolean } = {}) => toApp<Study>({ type: "study", url: `${home}/design/${id}/${was ? "before/" : ""}${option}`, width: SIZES[size].w, height: SIZES[size].h, times, area, motion }, 90_000, "Looking took too long");
export const SHEET_H = 760, MOTION_W = 330;
/** One picture per option with every size side by side: what Claude looks at to check its own work. */
export async function sheet(id: string, option: string, sizes: Size[]) {
  const base = join(store.dir(id), "preview", option), file = `${base}.png`, html = store.reel(id).options.find((o) => o.name === option)?.html ?? "";
  for (const end of [".png", ".txt", "-motion.png"]) rmSync(base + end, { force: true });
  const width = Math.round(sizes.reduce((s, z) => s + (SHEET_H * SIZES[z].w) / SIZES[z].h + 20, 20));
  const { png, checks } = await shot(`/design/${id}/sheet/${option}`, width, SHEET_H + 40, { check: true });
  mkdirSync(dirname(file), { recursive: true });
  const issues = sizes.flatMap((z, i) => (checks?.[i] ?? []).map((c) => ({ ...c, size: z })));
  // Moving designs also get a strip of moments, so the motion can be judged.
  if (moves(html)) writeFileSync(`${base}-motion.png`, (await shot(`/design/${id}/motion/${option}`, 6 * MOTION_W + 140, Math.round((MOTION_W * 16) / 9) + 40, { moments: 6 })).png);
  writeFileSync(`${base}.txt`, issues.length ? issues.map((c) => `${SIZES[c.size].ratio}: ${c.text}`).join("\n") : "No problems found by the automatic check.");
  writeFileSync(`${file}.tmp`, png);
  swap(`${file}.tmp`, file);
  return issues;
}
export const moves = (html: string) => /@keyframes\s|"seconds"\s*:\s*(0?\.)?[1-9]/.test(html);

/** A moving design as an MP4: every frame is drawn exactly, so nothing stutters. */
export async function film(id: string, option: string, size: Size, to: string, onProgress: (n: number) => void) {
  const d = store.reel(id), k = d.options.findIndex((o) => o.name === option);
  if (k < 0 || !SIZES[size]) throw new Error("That design is gone");
  if (!moves(d.options[k].html)) throw new Error("This design does not move yet. Press Animate first.");
  const { w, h } = SIZES[size], { current, title } = store.meta(id), folder = join(to, `Version ${current}`), file = join(folder, `${store.fileName(title)} design ${k + 1} ${SIZES[size].name.toLowerCase()} ${w}x${h}.mp4`);
  mkdirSync(folder, { recursive: true });
  await toApp({ type: "film", url: `${home}/design/${id}/${option}`, width: w, height: h, out: file, sound: /\bdata-sound\b/.test(d.options[k].html) }, 1_200_000, "Making the video took too long", onProgress);
  return file;
}

/** Every option in every size, exact pixels, in the folder of this version. Returns the files. */
export async function exportAll(id: string, only: string | undefined, size: Size | undefined, to: string, onProgress: (n: number) => void) {
  const d = store.reel(id), options = d.options.map((o, i) => ({ ...o, n: i + 1 })).filter((o) => !only || o.name === only);
  if (!options.length) throw new Error("There is nothing to export yet");
  const { current, title } = store.meta(id), out = join(to, `Version ${current}`), jobs = options.flatMap((o) => d.sizes.filter((z) => !size || z === size).map((z) => ({ o, z })));
  mkdirSync(out, { recursive: true });
  const files: string[] = [];
  for (const { o, z } of jobs) {
    const { w, h } = SIZES[z];
    const file = join(out, `${store.fileName(title)} design ${o.n} ${SIZES[z].name.toLowerCase()} ${w}x${h}.png`);
    writeFileSync(file, (await shot(`/design/${id}/${o.name}`, w, h, { fine: 48 })).png);
    files.push(file);
    onProgress(Math.round((files.length / jobs.length) * 100));
  }
  return files;
}
