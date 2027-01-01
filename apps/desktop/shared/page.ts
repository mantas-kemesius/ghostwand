// Runs inside a design's page: in the app's preview, and (as text) in the hidden window. Each function stands alone.
import type { Fault } from "./types.ts";

/** A design's page, with what our own code left on it for 3D scenes and drawings (web/scene.ts). */
export type Doc = Document & { __scenes?: { at: (ms: number, fine?: number) => void; seconds: number; issues: string[]; ink?: boolean }[]; __fine?: number };
type Line = { l: number; r: number; t: number; b: number };
type Item = { e: HTMLElement; s: CSSStyleDeclaration; size: number; text: string; lines: Line[] };
type Color = { r: number; g: number; b: number; a: number };

/** Holds every animation at a moment. Infinity: the finished design, which is also the still image. */
export function seek(doc: Doc, ms: number) {
  for (const a of doc.getAnimations()) {
    const end = Number(a.effect?.getComputedTiming().endTime);
    a.pause();
    a.currentTime = Number.isFinite(end) ? Math.min(ms, end) : Number.isFinite(ms) ? ms : 0;
  }
  for (const s of doc.__scenes ?? []) s.at(ms, doc.__fine);
}

/** How long a design moves, with time at the end to read it. 0: it does not move. */
export function length(doc: Doc) {
  const ends = doc.getAnimations().map((a) => Number(a.effect?.getComputedTiming().endTime)).filter(Number.isFinite);
  // A 3D scene says itself how long it is, with its own hold at the end.
  const scenes = Math.max(0, ...(doc.__scenes ?? []).map((s) => s.seconds * 1000));
  if (scenes) return Math.min(15000, Math.max(scenes, ends.length ? Math.max(...ends) + 600 : 0));
  if (!ends.length) return 0;
  return Math.min(15000, Math.max(3000, Math.max(...ends) + 1800, Number(doc.documentElement.dataset.seconds) * 1000 || 0));
}

/** Mistakes that stand still for a moment while a design moves. What is only passing by changes from one look to the next, so it is not named. */
export function during(doc: Doc, check: (doc: Doc) => Fault[], seek: (doc: Doc, ms: number) => void, length: (doc: Doc) => number): Fault[] {
  const total = length(doc), out: (Fault & { was: string })[] = [], until = Date.now() + 2500, bad = /^(cut|hidden|overlap|over|stray|margin|small)$/;
  if (!total) return out;
  const at = (t: number) => { seek(doc, t); return check(doc).filter((c) => bad.test(c.kind)); };
  const end = new Set(at(Infinity).map((c) => c.text));
  for (let i = 1; i < 10 && Date.now() < until; i++) {
    const t = (total * i) / 10, a = at(t);
    if (!a.length) continue;
    const b = at(Math.min(total, t + 350)).map((c) => c.text);
    for (const c of a) if (b.includes(c.text) && !end.has(c.text) && !out.some((o) => o.was === c.text)) out.push({ kind: c.kind, was: c.text, text: `At ${(t / 1000).toFixed(1)} s: ${c.text}` });
  }
  seek(doc, Infinity);
  return out.slice(0, 6).map(({ kind, text }) => ({ kind, text }));
}

/** What a careful eye would catch: cut-off, overlapping, tiny, faint or covered text, and broken or blurry pictures. */
export function check(doc: Doc): Fault[] {
  const win = doc.defaultView!, W = win.innerWidth, H = win.innerHeight, out: Fault[] = [], say = (kind: string, text: string) => { if (out.length < 12 && !out.some((x) => x.kind === kind && x.text === text)) out.push({ kind, text }); };
  const short = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 40 ? `${t.slice(0, 40)}…` : t; };
  const shows = (e: Element) => { for (let p: Element | null = e; p && p.nodeType === 1; p = p.parentElement) { const s = win.getComputedStyle(p); if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.15) return false; } return true; };
  const rgb = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number); return /^rgb/.test(c) && m ? { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 } : null; };
  const lum = ({ r, g, b }: Color) => { const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  for (const s of doc.__scenes ?? []) for (const i of s.issues) say("scene", `${s.ink ? "Drawing" : "3D scene"}: ${i}`);
  const items: Item[] = [];
  for (const e of doc.body.querySelectorAll<HTMLElement>("*")) {
    // What is written on a drawn screen or object is part of the picture, not the ad's own words.
    const logo = e.matches("img[data-logo]");
    if (e.closest("svg, [data-asset]") || e.getAttribute("aria-hidden") === "true" || !shows(e)) continue;
    const nodes = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim());
    if (!nodes.length && !logo) continue;
    const g = doc.createRange(); if (!logo) { g.setStartBefore(nodes[0]); g.setEndAfter(nodes.at(-1)!); }
    const rects = [...(logo ? [e.getBoundingClientRect()] : g.getClientRects())].filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const s = win.getComputedStyle(e), size = logo ? rects[0].height : parseFloat(s.fontSize), text = logo ? `${(e as HTMLImageElement).alt || "logo"} (logo)` : short(nodes.map((n) => n.textContent).join(" "));
    // Letters fill only the middle of their line.
    const lines = rects.map((r) => { const pad = logo ? 0 : Math.max(0, (r.height - size * 0.74) / 2); return { l: r.left, r: r.right, t: r.top + pad, b: r.bottom - pad }; });
    items.push({ e, s, size, text, lines });
    const L = Math.min(...lines.map((r) => r.l)), R = Math.max(...lines.map((r) => r.r)), T = Math.min(...lines.map((r) => r.t)), B = Math.max(...lines.map((r) => r.b));
    if (R <= 0 || L >= W || B <= 0 || T >= H) { say("cut", `“${text}” is outside the image`); continue; }
    if (L < -3 || R > W + 3 || T < -3 || B > H + 3) say("cut", `“${text}” is cut off at the edge`);
    else for (let p: Element | null = e; p && p !== doc.body; p = p.parentElement) {
      const o = win.getComputedStyle(p), c = p.getBoundingClientRect();
      if ((o.overflowX !== "visible" && (L < c.left - 3 || R > c.right + 3)) || (o.overflowY !== "visible" && (T < c.top - 3 || B > c.bottom + 3))) { say("cut", `“${text}” is cut off`); break; }
    }
    if (size < 22) say("small", `“${text}” is too small to read on a phone`);
    if (H / W > 1.7 && (T < 220 || B > H - 300)) say("covered", `“${text}” sits where the app’s own buttons cover a Story`);
    // Anything solid in front of the letters: a picture, a drawn phone, a shape. A thin line across them is a style.
    const solid = (u: Element, x: number, y: number) => {
      if (u === e || u.contains(e) || e.contains(u) || !shows(u)) return false;
      const us = win.getComputedStyle(u);
      if (u.tagName === "IMG") {
        const img = u as HTMLImageElement;
        if (!img.naturalWidth) return false;
        const r = u.getBoundingClientRect(), fit = us.objectFit, kx = r.width / img.naturalWidth, ky = r.height / img.naturalHeight, k = fit === "cover" ? Math.max(kx, ky) : Math.min(kx, ky), sx = fit === "fill" ? kx : k, sy = fit === "fill" ? ky : k;
        const px = (x - r.left - (r.width - img.naturalWidth * sx) / 2) / sx, py = (y - r.top - (r.height - img.naturalHeight * sy) / 2) / sy;
        try { const cv = doc.createElement("canvas"); cv.width = cv.height = 1; const g2 = cv.getContext("2d")!; g2.drawImage(img, -px, -py); return g2.getImageData(0, 0, 1, 1).data[3] > 200; } catch { return false; }
      }
      if (u.closest("svg")) { const f = rgb(us.fill); return /^(path|rect|circle|ellipse|polygon)$/.test(u.tagName) && !!f && f.a * Number(us.fillOpacity) > 0.8; }
      const b = rgb(us.backgroundColor);
      return !!b && b.a > 0.8;
    };
    const behind = (x: number, y: number) => { for (const u of doc.elementsFromPoint(x, y)) { if (u === e || e.contains(u) || u.contains(e)) return false; if (solid(u, x, y)) return true; } return false; };
    if (lines.some((l) => [0.1, 0.3, 0.5, 0.7, 0.9].some((q) => { const x = l.l + (l.r - l.l) * q, h = l.b - l.t; return x > 0 && x < W && l.t > 0 && l.b < H && behind(x, l.t + h * 0.22) && behind(x, l.t + h * 0.78); }))) say("hidden", `“${text}” is partly hidden behind something`);
    const c = rgb(s.color), m = lines[0];
    if (!logo && c && c.a > 0.5) for (const u of doc.elementsFromPoint(Math.min(W - 2, Math.max(1, (m.l + m.r) / 2)), Math.min(H - 2, Math.max(1, (m.t + m.b) / 2)))) {
      const us = win.getComputedStyle(u);
      if (/^(IMG|VIDEO|svg|CANVAS)$/i.test(u.tagName) || us.backgroundImage !== "none") break;
      const bg = rgb(us.backgroundColor);
      if (!bg || bg.a < 0.9) continue;
      const a = lum(c), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < (size >= 60 ? 1.8 : 3)) say("faint", `“${text}” is hard to read on its background`);
      break;
    }
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    if (a.lines.some((x) => b.lines.some((y) => { const w = Math.min(x.r, y.r) - Math.max(x.l, y.l), h = Math.min(x.b, y.b) - Math.max(x.t, y.t); return w > 6 && h > 6 && w * h > 0.12 * Math.min((x.r - x.l) * (x.b - x.t), (y.r - y.l) * (y.b - y.t)); }))) say("overlap", `“${a.text}” overlaps “${b.text}”`);
  }
  // How the words stand: with room between them, on shared edges, nothing left over somewhere. Words on a turned thing belong to that thing.
  const turned = (e: Element) => { for (let p: Element | null = e; p && p !== doc.body; p = p.parentElement) { const m = /^matrix\(([^)]+)/.exec(win.getComputedStyle(p).transform)?.[1].split(",").map(Number); if (m && Math.abs(m[1]) > 0.01) return true; } return false; };
  const blocks = new Map<Element, Item>(), unit = Math.min(W, H) / 1080, px = (n: number) => `${Math.round(n)}px`;
  for (const i of items) {
    if (turned(i.e)) continue;
    const e = i.e.closest<HTMLElement>("h1,h2,h3,p,li,.cta") ?? i.e, b = blocks.get(e) ?? { e, size: 0, lines: [], s: i.s, text: short(e.innerText || e.textContent || "") || i.text };
    if (i.size > b.size) { b.size = i.size; b.s = i.s; }
    b.lines.push(...i.lines); blocks.set(e, b);
  }
  const all = [...blocks.values()].map((b) => ({ ...b, l: Math.min(...b.lines.map((x) => x.l)), r: Math.max(...b.lines.map((x) => x.r)), t: Math.min(...b.lines.map((x) => x.t)), b: Math.max(...b.lines.map((x) => x.b)) })).filter((b) => b.r > 0 && b.l < W && b.b > 0 && b.t < H), head = all.find((b) => b.e.tagName === "H1");
  for (const b of all) {
    const rows = [...new Set(b.lines.map((x) => Math.round(x.b)))].sort((x, y) => x - y).filter((y, i, a) => !i || y - a[i - 1] > b.size * 0.4), pitch = Math.min(...rows.slice(1).map((y, i) => y - rows[i])) / b.size, track = (parseFloat(b.s.letterSpacing) || 0) / b.size;
    if (rows.length > 1 && pitch < (b.size >= 80 ? 0.94 : 1.12)) say("spacing", `The lines of “${b.text}” stand too close: line-height ${pitch.toFixed(2)}, use ${b.size >= 80 ? "1" : "1.25"} or more`);
    if (track < (b.size >= 80 || b.text.length < 14 ? -0.036 : -0.016)) say("spacing", `The letters of “${b.text}” almost touch: letter-spacing ${track.toFixed(3)}em, use ${b.size >= 80 ? "-0.02em" : "0"}`);
    const edge = Math.min(b.l, W - b.r, b.t, H - b.b);
    if (edge >= -3 && edge < 60 * unit) say("margin", `“${b.text}” is only ${px(edge)} from the edge; keep the same margin of about 84px everywhere`);
    if (head && b !== head && W / H < 1.5 && Math.min(b.b, head.b) - Math.max(b.t, head.t) > b.size * 0.3) say("stray", `“${b.text}” stands beside the headline like a leftover. Put it under the words, or alone at the other end of the image, on the same edge`);
  }
  // A name and its line are one thing: the line right under the name.
  for (const s of doc.querySelectorAll("[data-sign]")) {
    const own = all.filter((b) => s.contains(b.e)).sort((a, b) => a.t - b.t);
    for (let i = 1; i < own.length; i++) {
      const a = own[i - 1], b = own[i], gap = b.t - a.b;
      if (gap < -0.3 * b.size) say("stray", `“${a.text}” and “${b.text}” stand side by side; put the line right under the name`);
      else if (gap > Math.max(48 * unit, a.size * 0.9)) say("spacing", `“${b.text}” is ${px(gap)} below “${a.text}” and looks lost; keep the two together, about 20px apart`);
    }
  }
  // Frames, cards and other plain shapes need the same room around the words as a drawing does.
  for (const u of doc.body.querySelectorAll("*")) {
    if (u.closest("[data-words], svg, canvas") || !shows(u)) continue;
    const us = win.getComputedStyle(u), r = u.getBoundingClientRect(), bg = rgb(us.backgroundColor), line = ["Top", "Right", "Bottom", "Left"].some((k) => parseFloat(us[`border${k}Width` as "borderTopWidth"]) >= 1 && (rgb(us[`border${k}Color` as "borderTopColor"])?.a ?? 1) > 0.3);
    if ((!line && !(bg && bg.a > 0.3)) || r.width < 4 || r.height < 4 || r.width >= W * 0.95) continue;
    for (const b of all) {
      if (u.contains(b.e) || b.e.contains(u) || out.some((o) => o.kind === "over" && o.text.includes(b.text))) continue;
      const room = Math.max(26 * unit, b.size * 0.24);
      if (b.lines.some((x) => x.l < r.right + room && x.r > r.left - room && x.t < r.bottom + room && x.b > r.top - room && !(x.l >= r.left && x.r <= r.right && x.t >= r.top && x.b <= r.bottom))) say("over", `A shape touches or comes too close to “${b.text}”; leave at least ${px(room + 14 * unit)} between them`);
    }
  }
  // A drawing or 3D scene is one flat element, so its pixels tell whether something is behind the words or only its background.
  for (const c of doc.querySelectorAll<HTMLCanvasElement>("canvas[data-ink], canvas[data-scene]")) {
    if (!shows(c) || !c.width) continue;
    const r = c.getBoundingClientRect(), kx = c.width / r.width, ky = c.height / r.height;
    for (const b of all) for (const x of b.lines) for (const room of [0, Math.max(26 * unit, b.size * 0.24)]) {
      const l = Math.max(x.l - room, r.left), t = Math.max(x.t - room, r.top), w = Math.min(x.r + room, r.right) - l, h = Math.min(x.b + room, r.bottom) - t;
      if (w < 8 || h < 8) continue;
      try {
        const p = doc.createElement("canvas"), g = p.getContext("2d")!; p.width = 60; p.height = 16; g.drawImage(c, (l - r.left) * kx, (t - r.top) * ky, w * kx, h * ky, 0, 0, 60, 16);
        const d = g.getImageData(0, 0, 60, 16).data, near = new Map<string, number>(); let n = 0;
        for (let i = 0; i < d.length; i += 4) { const k = d[i + 3] < 40 ? "none" : [d[i], d[i + 1], d[i + 2]].map((v) => Math.round(v / 40)).join(); near.set(k, (near.get(k) ?? 0) + 1); n++; }
        // Neighbouring shades of one background count together; anything else is a thing.
        const top = [...near].sort((p, q) => q[1] - p[1])[0][0], like = (k: string) => k === top || (k !== "none" && top !== "none" && k.split(",").every((v, i) => Math.abs(Number(v) - Number(top.split(",")[i])) <= 1));
        if ([...near].reduce((s, [k, v]) => s + (like(k) ? 0 : v), 0) / n > (room ? 0.03 : 0.06) && !out.some((o) => o.kind === "over" && o.text.includes(b.text))) say("over", room ? `The picture comes too close to “${b.text}”; leave at least ${px(room + 14 * unit)} between them` : `“${b.text}” runs over the picture; move or shrink the picture so that nothing is behind the words`);
      } catch { /* cannot be read */ }
    }
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const [a, b] = all[i].t <= all[j].t ? [all[i], all[j]] : [all[j], all[i]], big = Math.max(a.size, b.size), gap = b.t - a.b, need = Math.max(26 * unit, big * 0.42);
    if (a.e.contains(b.e) || b.e.contains(a.e) || a.e.closest("[data-sign]") && a.e.closest("[data-sign]") === b.e.closest("[data-sign]")) continue;
    if (gap > -0.2 * b.size && gap < need && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0) say("spacing", `Only ${px(Math.max(0, gap))} between “${a.text}” and “${b.text}”; give it ${px(Math.max(40 * unit, big * 0.5))} or more`);
    const off = Math.abs(a.l - b.l), centered = Math.abs(a.l + a.r - b.l - b.r) < 12;
    if (off > 10 * unit && off < 44 * unit && !centered && Math.abs(a.r - b.r) > 8) say("align", `“${a.text}” and “${b.text}” are almost on one edge, but ${px(off)} apart; put them on the same one`);
  }
  if (all.length > 2) for (const b of all) if (!b.e.closest("[data-sign]") && !all.some((o) => o !== b && (Math.abs(o.l - b.l) <= 10 * unit || Math.abs(o.r - b.r) <= 10 * unit || Math.abs(o.l + o.r - b.l - b.r) <= 20 * unit || (o.e.parentElement === b.e.parentElement && Math.abs(o.b - b.b) < 6)))) say("align", `“${b.text}” lines up with no other words; put it on an edge they share`);
  for (const e of doc.images) {
    if (!shows(e)) continue;
    const r = e.getBoundingClientRect(), name = decodeURIComponent((e.getAttribute("src") ?? "").split("/").at(-1)!);
    if (!e.naturalWidth) say("broken", `The picture ${name} is missing`);
    else if (!/\.svg$/i.test(name) && r.width > 60) { const cover = win.getComputedStyle(e).objectFit === "contain" ? Math.min(r.width / e.naturalWidth, r.height / e.naturalHeight) : Math.max(r.width / e.naturalWidth, r.height / e.naturalHeight); if (cover > 1.6) say("blurry", `The picture ${name} is stretched and looks blurry`); }
  }
  return out;
}
