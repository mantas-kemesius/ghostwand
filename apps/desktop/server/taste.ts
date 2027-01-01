// What the user liked and did not, per product: data/.brands/<id>/taste.json, with a picture of each liked design in liked/.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { texts } from "../shared/diff-image.ts";
import * as brands from "./brands.ts";
import * as store from "./store.ts";
import { swap } from "./system.ts";
import type { Opinion } from "../shared/types.ts";

const file = (id: string) => join(brands.dir(id), "taste.json");
export const list = (id: string): Opinion[] => { try { return JSON.parse(readFileSync(file(id), "utf8")); } catch { return []; } };
const save = (id: string, l: Opinion[]) => { writeFileSync(`${file(id)}.tmp`, JSON.stringify(l, null, 2)); swap(`${file(id)}.tmp`, file(id)); };

/** @param like true, false, or null to take it back */
export function rate(draft: string, option: string, like: boolean | null, why?: unknown) {
  const d = store.reel(draft), o = d.options.find((x) => x.name === option);
  if (!o) throw Object.assign(new Error("That design is gone"), { status: 404 });
  const mark = store.mark(o.html), key = `${draft}-${option}-${mark}`, liked = join(brands.dir(d.brand), "liked"), pic = join(liked, `${key}.png`), marks = { ...store.meta(draft).marks };
  let l = list(d.brand).filter((x) => x.key !== key);
  rmSync(pic, { force: true });
  delete marks[option];
  if (like !== null) {
    marks[option] = { mark, like, why: String(why ?? "").slice(0, 200) };
    l.push({ key, like, why: marks[option].why, headline: (texts(/<h1[\s\S]*?<\/h1>/i.exec(o.html)?.[0] ?? o.html)[0] ?? "").slice(0, 120), at: Date.now() });
    const shot = join(store.dir(draft), "preview", `${option}.png`);
    if (like && existsSync(shot)) { mkdirSync(liked, { recursive: true }); copyFileSync(shot, pic); }
  }
  // The newest say the most; older ones make room.
  for (const x of l.slice(0, -30)) rmSync(join(liked, `${x.key}.png`), { force: true });
  save(d.brand, l.slice(-30));
  store.setMeta(draft, { marks });
}

/** Forgets one opinion, from the product page. */
export function forget(id: string, key: string) {
  if (!/^[\w-]+$/.test(key)) return;
  save(id, list(id).filter((x) => x.key !== key));
  rmSync(join(brands.dir(id), "liked", `${key}.png`), { force: true });
}

/** For the designer: what to do more of, and less of. */
export function brief(id: string) {
  const l = list(id), line = (x: Opinion) => `- “${x.headline}”${x.why ? `: ${x.why}` : ""}`, yes = l.filter((x) => x.like).slice(-8), no = l.filter((x) => !x.like).slice(-10);
  const seen = yes.filter((x) => existsSync(join(brands.dir(id), "liked", `${x.key}.png`))).slice(-2).map((x) => join(brands.dir(id), "liked", `${x.key}.png`)), ref = brands.get(id).inspiration.slice(-4).map((f) => join(brands.dir(id), "inspiration", f));
  return [
    yes.length && `The user liked these earlier designs:\n${yes.map(line).join("\n")}`,
    no.length && `The user did not like these. Avoid what they have in common:\n${no.map(line).join("\n")}`,
    seen.length && `Before the first design in a conversation, Read this to see their taste, then make something new, not a copy: ${seen.join(" , ")}`,
    ref.length && `Ads by others the user admires. Read them once before the first design. Learn from the idea, layout, type sizes and mood. Never copy their words, logos, pictures or characters: ${ref.join(" , ")}`,
  ].filter(Boolean).join("\n\n");
}
