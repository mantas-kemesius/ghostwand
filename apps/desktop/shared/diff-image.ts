// What changed between two versions of a set of ad images.
import { sentence } from "./steps.ts";
import type { Change } from "./change.ts";
import type { Size } from "./types.ts";

export type ImageDoc = { kind: "image"; title: string; brand: string; sizes: Size[]; options: { name: string; html: string }[] };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (NAMED[e] ?? m))).replace(/\s+/g, " ").trim();
/** The words on the image, in order. Inline tags do not split a sentence. */
export const texts = (html: string) =>
  (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html).replace(/<!--[\s\S]*?-->|<(style|script|svg)\b[\s\S]*?<\/\1>/gi, "").replace(/<\/(span|b|strong|em|i|u|mark|small)>\s*<(?=[a-z])/gi, (m) => ` ${m}`).replace(/<\/?(span|b|strong|em|i|u|mark|small|br|wbr)\b[^>]*>/gi, (m) => (/br/i.test(m) ? " " : "")).split(/<[^>]+>/).map(plain).filter(Boolean);

/** The headline, or the first words when there is none. */
const title = (html: string) => texts(/<h1\b[\s\S]*?<\/h1>/i.exec(html)?.[0] ?? "")[0] ?? texts(html)[0];
const all = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1]).join("\n");
const KINDS: [string, RegExp][] = [["motion", /^(animation|transition|offset)/], ["colors", /^(color|background|fill|stroke$|--)/], ["lettering", /^(font|letter|line-height|text|word)/], ["layout", /^(position|inset|top|left|right|bottom|width|height|m(ax|in)-|margin|padding|display|grid|flex|gap|align|justify|place|order|transform|translate|scale|rotate|object|aspect|overflow|white)/]];
/** What is different about the look of a page, in a few words a person would use. */
export function looks(was: string, now: string) {
  const out = new Set<string>(), css = (h: string) => all(h, /<style\b[^>]*>([\s\S]*?)<\/style>/gi), moves = (c: string) => (c.match(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g) ?? []).join("\n"), still = (c: string) => c.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const a = css(was), b = css(now), pick = (h: string, re: RegExp) => all(h, re);
  if (moves(a) !== moves(b)) out.add("motion");
  if (pick(was, /<img\b[^>]*\ssrc="([^"]*)/gi) !== pick(now, /<img\b[^>]*\ssrc="([^"]*)/gi)) out.add("picture");
  // The data in a page is its sound, a drawing with brushes, or a 3D scene.
  const data = (h: string) => { const n: Record<string, string> = { sound: "", drawing: "", "3D scene": "" }, ink = new Set([...h.matchAll(/\sdata-ink="([^"]*)/gi)].map((m) => m[1])); for (const m of h.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) if (!/\sdata-timeline\b/i.test(m[1])) n[/\sdata-sound\b/i.test(m[1]) ? "sound" : ink.has(/\sid="([^"]*)/i.exec(m[1])?.[1] ?? "") ? "drawing" : "3D scene"] += m[2]; return n; };
  const d = data(was), e = data(now);
  for (const k of Object.keys(d)) if (d[k] !== e[k]) out.add(k);
  if (pick(was, /<svg\b([\s\S]*?)<\/svg>/gi) !== pick(now, /<svg\b([\s\S]*?)<\/svg>/gi)) out.add("drawing");
  const rules = (h: string, c: string) => { const n = new Map(); for (const m of `${still(c)};${pick(h.replace(/<svg\b[\s\S]*?<\/svg>/gi, ""), /\sstyle="([^"]*)/gi)}`.matchAll(/(?:^|[;{\s])(-{0,2}[a-z][\w-]*)\s*:\s*([^;{}]+)(?=[;}\n]|$)/gi)) { const k = `${m[1].toLowerCase()}:${m[2].trim()}`; n.set(k, (n.get(k) ?? 0) + 1); } return n; };
  const x = rules(was, a), y = rules(now, b);
  for (const k of new Set([...x.keys(), ...y.keys()])) if (x.get(k) !== y.get(k)) { const kind = KINDS.find(([, re]) => re.test(k.split(":")[0]))?.[0]; if (kind) out.add(kind); }
  const tags = (h: string) => (h.replace(/<(svg|style|script)\b[\s\S]*?<\/\1>/gi, "").match(/<[a-z][\w-]*/gi) ?? []).join();
  if (tags(was) !== tags(now)) out.add("layout");
  return ["colors", "lettering", "layout", "picture", "drawing", "3D scene", "motion", "sound"].filter((k) => out.has(k));
}

export function diffImage(a: ImageDoc, b: ImageDoc): Change[] {
  const out: Change[] = [];
  if (!a || !b) return out;
  b.options.forEach((o, i) => {
    const was = a.options.find((x) => x.name === o.name);
    if (!was) return out.push({ scene: null, option: o.name, kind: "added", did: [], text: sentence(i + 1, [], true), to: title(o.html) });
    if (was.html === o.html) return;
    const x = texts(was.html), y = texts(o.html), gone = x.filter((t) => !y.includes(t)), fresh = y.filter((t) => !x.includes(t));
    const did = [...(gone.length || fresh.length ? ["words"] : []), ...looks(was.html, o.html)];
    if (did[0] === "words") out.push({ scene: null, option: o.name, kind: "line", did, text: sentence(i + 1, did), from: gone.slice(0, 2).join(" / ") || undefined, to: fresh.slice(0, 2).join(" / ") || undefined });
    else out.push({ scene: null, option: o.name, kind: "scene", did, text: sentence(i + 1, did) });
  });
  a.options.forEach((o, i) => { if (!b.options.some((x) => x.name === o.name)) out.push({ scene: null, kind: "removed", text: `Removed design ${i + 1}`, from: title(o.html) }); });
  if (a.sizes.join() !== b.sizes.join()) out.push({ scene: null, kind: "reel", text: "Sizes" });
  if (a.title !== b.title) out.push({ scene: null, kind: "reel", text: "Title", from: a.title, to: b.title });
  return out;
}
