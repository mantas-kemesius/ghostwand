// The scenes of a video. Claude names them in its page, before it draws anything:
// <script type="application/json" data-timeline>[{"t":0,"name":"Letters ask a question"},…]</script>

export type Scene = { t: number; end: number; name: string };

/** The scenes as they are written, also while the page is still arriving. */
export function planned(html: unknown) {
  const m = /<script\b(?=[^>]*\bdata-timeline\b)[^>]*>([\s\S]*?)(?:<\/script>|$)/i.exec(String(html ?? ""));
  if (!m) return [];
  const out: { t: number; name: string }[] = [];
  for (const [one] of m[1].matchAll(/\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*\}/g)) try {
    const s = JSON.parse(one), name = String(s.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (Number.isFinite(s.t) && s.t >= 0 && name) out.push({ t: s.t, name });
  } catch { /* not whole */ }
  return out.sort((a, b) => a.t - b.t).filter((s, i, l) => !i || s.t - l[i - 1].t > 0.05).slice(0, 12);
}

/** What the timeline shows, each with its end. A video whose scenes have no names is cut into equal stretches. `seconds` 0: not known yet. */
export function scenes(html: string, seconds = 0): Scene[] {
  const all = planned(html), end = seconds || (all.length ? all.at(-1)!.t + 1.5 : 0), l = all.filter((s) => s.t < end - 0.05);
  if (l.length) { l[0].t = 0; return l.map((s, i) => ({ ...s, end: l[i + 1]?.t ?? end })); }
  const n = Math.min(6, Math.max(3, Math.round(end / 1.2)));
  return end ? Array.from({ length: n }, (_, i) => ({ t: (end * i) / n, end: (end * (i + 1)) / n, name: "" })) : [];
}
/** Which scene a moment is in. */
export const sceneAt = (l: Scene[], t: number) => Math.max(0, l.findLastIndex((s) => s.t <= t + 0.001));

/** The second of the video that a piece of a page is about: the last time written in it, or null. Works on text whose quotes are still escaped. */
export function moment(text: unknown) {
  let last: number | null = null;
  for (const m of String(text ?? "").matchAll(/\\?"t\\?"\s*:\s*(\d*\.?\d+)(?=[\s,}])|\banimation-delay\s*:\s*(\d*\.?\d+)(m?)s\b|\banimation\s*:([^;}"]+)[;}"]/g)) {
    if (m[1]) last = Number(m[1]);
    else if (m[2]) last = Number(m[2]) / (m[3] ? 1000 : 1);
    // In the short form the first time is how long it takes, the second when it starts.
    else { const t = [...m[4].split(/,(?![^(]*\))/).at(-1)!.matchAll(/(?:^|\s)(\d*\.?\d+)(m?)s\b/g)]; if (t.length) last = t[1] ? Number(t[1][1]) / (t[1][2] ? 1000 : 1) : 0; }
  }
  return last !== null && last <= 60 ? last : null;
}

const data = (html: unknown) => new Map([...String(html ?? "").matchAll(/<script\b([^>]*\bapplication\/json\b[^>]*)>([\s\S]*?)<\/script>/gi)].flatMap(([, a, text]) => { try { return [[/\bid\s*=\s*"([^"]*)"/.exec(a)?.[1] ?? /\bdata-(\w+)/.exec(a)?.[0] ?? "", JSON.parse(text)]]; } catch { return []; } }));
/** From when to when a drawn thing shows, by what its own `move` says. */
function shown(o: any) {
  const keys: any[] = Array.isArray(o.move) ? o.move : [], fade = keys.filter((k) => k.opacity !== undefined), draw = keys.filter((k) => k.draw !== undefined);
  const i = fade.findIndex((k) => k.opacity > 0.4);
  if (fade.length && i < 0) return { from: 0, to: Infinity };
  return { from: Math.max(i > 0 ? fade[i].t : 0, draw[0]?.draw < 0.5 ? draw.find((k) => k.draw >= 0.9)?.t ?? 0 : 0), to: i < 0 ? Infinity : fade.slice(i).find((k) => k.opacity <= 0.4)?.t ?? Infinity };
}
/**
 * Where in the video the drawings, scenes and sounds of a page changed: from when to when the changed thing shows.
 * A change to one step of a movement is that very moment. null: nothing in them changed.
 */
export function changedAt(before: string, after: string): { from: number; to: number } | null {
  const old = data(before);
  for (const [id, now] of data(after)) {
    const was = old.get(id);
    if (was === undefined || JSON.stringify(was) === JSON.stringify(now)) continue;
    let a: any = was, b: any = now, from = 0, to = Infinity;
    for (;;) {
      if (Array.isArray(a) && Array.isArray(b)) {
        const had = new Set(a.map((x) => JSON.stringify(x))), have = new Set(b.map((x) => JSON.stringify(x)));
        const i = b.findIndex((x) => !had.has(JSON.stringify(x))), gone = a.find((x) => !have.has(JSON.stringify(x)));
        if (i < 0) { a = undefined; b = gone; } // taken away: where it was
        else { const x = b[i]; a = x?.id !== undefined ? a.find((y) => y?.id === x.id) : a.length === b.length ? a[i] : undefined; b = x; }
      } else if (a && b && typeof a === "object" && typeof b === "object") {
        const k = [...new Set([...Object.keys(b), ...Object.keys(a)])].find((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))!;
        // A thing that has got its first movement, or lost it, is seen where that starts.
        a = a[k]; b = b[k];
      } else break;
      if (!b || typeof b !== "object") break;
      if (Number.isFinite(b.t)) return { from: b.t, to: b.t };
      if (!Array.isArray(b)) { const w = shown(b); from = Math.max(from, w.from); to = Math.min(to, w.to); }
      if (a === undefined) break;
    }
    return { from, to: Math.max(from, to) };
  }
  return null;
}
