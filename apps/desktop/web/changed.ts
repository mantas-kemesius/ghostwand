import { length } from "../shared/page.ts";
import { changedAt } from "../shared/timeline.ts";

type Rules = Map<string, string>;
/** Every rule of a page's own styles, by its text. What it is about: a selector, or a movement by name (`@name`). */
function rules(html: string): Rules {
  const out: Rules = new Map(), read = (l: CSSRuleList, where: string) => { for (const r of l) {
    if (r instanceof CSSStyleRule) out.set(where + r.cssText, r.selectorText);
    else if (r instanceof CSSKeyframesRule) out.set(where + r.cssText, `@${r.name}`);
    else if (r instanceof CSSGroupingRule) read(r.cssRules, `${where}${(r as CSSMediaRule).conditionText ?? ""} `);
  } };
  for (const [, css] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) { const s = new CSSStyleSheet(); try { s.replaceSync(css); read(s.cssRules, ""); } catch { /* not whole */ } }
  return out;
}
const body = (html: string) => { const b = new DOMParser().parseFromString(html, "text/html").body; for (const x of b.querySelectorAll("script, style")) x.textContent = ""; return b; };
/** The smallest thing that holds the first difference, by its place in the new page. */
function differs(a: Element, b: Element, path: number[] = []): number[] | null {
  if (a.isEqualNode(b)) return null;
  if (a.children.length !== b.children.length) { const had = new Set([...a.children].map((x) => x.outerHTML)), i = [...b.children].findIndex((x) => !had.has(x.outerHTML)); return i < 0 ? path : [...path, i]; }
  for (let i = 0; i < b.children.length; i++) { const d = differs(a.children[i], b.children[i], [...path, i]); if (d) return d; }
  return path;
}

/** The second of the video where a change can be seen: where the changed thing arrives. null: it is there all the time, or nothing changed. `d` is the page as it is now. */
export function changeShows(before: string, after: string, d: Document): number | null {
  const drawn = changedAt(before, after);
  if (drawn) return drawn.from === drawn.to ? drawn.from : drawn.from > 0 || drawn.to < Infinity ? drawn.from + Math.min(0.1, (drawn.to - drawn.from) / 2) : null;
  const total = length(d), all = d.getAnimations(), of = (a: Animation) => (a.effect as KeyframeEffect).target;
  if (!total || !all.length) return null;
  const was = rules(before), about = [...rules(after)].filter(([k]) => !was.has(k)).map(([, x]) => x), things: Element[] = [];
  for (const x of about) {
    if (x[0] === "@") {
      const a = all.find((a) => (a as CSSAnimation).animationName === x.slice(1)), t = a?.effect!.getComputedTiming();
      if (t) return Math.min(total, Number(t.delay) + Number(t.duration) * 0.6) / 1000;
    } else try { things.push(...d.querySelectorAll(x.replace(/::?(before|after|first-l\w+)\b/g, "") || "*")); } catch { /* not a selector this page knows */ }
  }
  const path = differs(body(before), body(after)), e = path?.reduce<Element | null>((x, i) => x?.children[i] ?? null, d.body);
  if (e) things.unshift(e);
  const view = d.defaultView!, then = all.map((a) => a.currentTime), N = 48;
  const shows = (e: Element) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.bottom <= 0 || r.left >= view.innerWidth || r.top >= view.innerHeight) return false;
    for (let p: Element | null = e; p; p = p.parentElement) { const s = view.getComputedStyle(p); if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.6) return false; }
    return true;
  };
  // Only what comes or goes has a moment of its own.
  const some = [...new Set(things)].filter((e) => all.some((a) => of(a)?.contains(e))).slice(0, 6), seen = some.map(() => [] as boolean[]);
  for (let i = 0; i <= N && some.length; i++) {
    for (const a of all) { const end = Number(a.effect!.getComputedTiming().endTime), t = (total * i) / N; a.currentTime = Number.isFinite(end) ? Math.min(t, end) : t; }
    some.forEach((e, k) => seen[k].push(shows(e)));
  }
  all.forEach((a, i) => { a.currentTime = then[i]; });
  for (const l of seen) {
    const from = l.indexOf(true), to = l.indexOf(false, from + 1);
    if (from < 0 || (from === 0 && to < 0)) continue;
    return (Math.min(from + 2, to < 0 ? N : (from + to) / 2) * total) / N / 1000;
  }
  return null;
}
