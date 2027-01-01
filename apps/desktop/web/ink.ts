// Draws illustrations by hand, so to say: brushes, textured fills, shapes that turn into others, and figures with joints.
// Like a 3D scene it is data that Claude writes: <canvas data-ink="id"></canvas> and <script type="application/json" id="id">{…}</script>.
// Every frame is made from the time alone, so the preview, Claude's own check and the exported video are the same.
import { EASE, HEX, list, num, track, type Any, type Key, type Mounted } from "./scene";

type P = [number, number];
type Look = { points: P[]; closed: boolean }[];
type Item = { n: Any; seed: number; keys: Key[]; kids: Item[]; shapes: Look | null; kept: { key: string; c: HTMLCanvasElement; x: number; y: number } | null; path: Path2D | null };
export const BRUSHES = ["pen", "ink", "pencil", "marker", "chalk", "brush", "airbrush"], FILLS = ["flat", "gouache", "watercolor", "grain", "hatch", "crosshatch", "dots", "pencil"];

const random = (seed: number) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h; };
/** Wanders slowly and smoothly along a line. */
const drift = (r: () => number) => { const a = Array.from({ length: 64 }, () => r() * 2 - 1); return (t: number) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f), g = (k: number) => a[((k % 64) + 64) % 64]; return g(i) + (g(i + 1) - g(i)) * u; }; };

/** An SVG path as points at even distances, one list for every piece of it. */
const known = new Map<string, Look>();
function sample(d: string): Look {
  const had = known.get(d); if (had) return had;
  const out: Look = [], ns = "http://www.w3.org/2000/svg";
  // Pieces are measured one by one; a small "m" counts from where the piece before it began.
  const whole = d.replace(/[^\w\s.,+-]/g, "").slice(0, 40000).split(/(?=[Mm])/).map((x) => x.trim()).filter(Boolean);
  let from: P = [0, 0];
  for (const w of whole) {
    const e = document.createElementNS(ns, "path"), rel = w[0] === "m"; e.setAttribute("d", rel && out.length ? `M${from[0]} ${from[1]}${w}` : w);
    const len = e.getTotalLength(); if (!(len > 0)) continue;
    const n = Math.min(900, Math.max(12, Math.round(len / 4))), points: P[] = [];
    for (let i = 0; i <= n; i++) { const p = e.getPointAtLength((len * i) / n); points.push([p.x, p.y]); }
    const closed = /z\s*$/i.test(w); from = points[0];
    out.push({ points, closed });
  }
  if (!out.length) throw new Error("its path draws nothing");
  if (known.size > 600) known.clear();
  known.set(d, out); return out;
}
/** Between two shapes: the same number of points on both, starting where they are nearest. */
function between(a: Look, b: Look, t: number): Look {
  if (t <= 0) return a; if (t >= 1) return b;
  const even = (l: P[], n: number): P[] => Array.from({ length: n + 1 }, (_, i) => { const f = (i / n) * (l.length - 1), k = Math.min(l.length - 2, Math.floor(f)), u = f - k; return [l[k][0] + (l[k + 1][0] - l[k][0]) * u, l[k][1] + (l[k + 1][1] - l[k][1]) * u]; });
  const area = (l: P[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => {
    const x = a[Math.min(i, a.length - 1)], y = b[Math.min(i, b.length - 1)], n = 240, p = even(x.points, n); let q = even(y.points, n);
    if (x.closed && y.closed) {
      if (Math.sign(area(p)) !== Math.sign(area(q))) q.reverse();
      const mid = (l: P[]) => l.reduce((s, v) => [s[0] + v[0] / l.length, s[1] + v[1] / l.length], [0, 0]), cp = mid(p), cq = mid(q); let best = 0, least = Infinity;
      for (let s = 0; s < n; s += 4) { let d = 0; for (let k = 0; k < n; k += 8) { const v = q[(k + s) % n]; d += (p[k][0] - cp[0] - v[0] + cq[0]) ** 2 + (p[k][1] - cp[1] - v[1] + cq[1]) ** 2; } if (d < least) { least = d; best = s; } }
      q = Array.from({ length: n + 1 }, (_, k) => q[(k + best) % n]);
    }
    return { closed: x.closed && y.closed, points: p.map((v, k) => [v[0] + (q[k][0] - v[0]) * t, v[1] + (q[k][1] - v[1]) * t] as P) };
  });
}
const trace = (look: Look) => { const p = new Path2D(); for (const { points, closed } of look) { points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); if (closed) p.closePath(); } return p; };

/** One brush along one line. `u` is the size of a unit in pixels, so grain looks the same in every export. */
function stroke(c: CanvasRenderingContext2D, line: Look[number], s: Any, seed: number, part: number) {
  const r = random(seed), w = Math.max(0.2, num(s.width, 6)), brush = BRUSHES.includes(s.brush) ? s.brush : "ink", color = HEX.test(s.color) ? s.color : "#1a1a1a", rough = num(s.rough, 0.35), taper = num(s.taper, brush === "ink" || brush === "brush" ? 0.8 : 0);
  const all = line.points, end = Math.max(1, Math.round((all.length - 1) * part)), wx = drift(r), wy = drift(r), press = drift(r), pts = all.slice(0, end + 1).map(([x, y], i): P => { const k = i / 14; return [x + wx(k) * rough * w * 0.28, y + wy(k + 9) * rough * w * 0.28]; });
  if (line.closed && part >= 1) pts[pts.length - 1] = pts[0];
  const wide = (i: number) => { const f = i / (all.length - 1), ends = line.closed ? 1 : Math.min(1, Math.min(f, 1 - f) * 7 + (1 - taper)); return w * Math.max(0.05, ends) * (1 + press(i / 18) * rough * 0.45); };
  const normal = (i: number): P => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; };
  c.save(); c.fillStyle = c.strokeStyle = color; c.lineCap = c.lineJoin = "round"; c.globalAlpha *= num(s.opacity, 1);
  if (brush === "pen") { c.lineWidth = w; c.stroke(trace([{ points: pts, closed: line.closed && part >= 1 }])); }
  else if (brush === "ink" || brush === "marker") {
    // The line has an outline of its own: thicker where the hand presses.
    if (brush === "marker") c.globalAlpha *= 0.82;
    const flat = brush === "marker", side = (k: number) => pts.map((p, i): P => { const [x, y] = normal(i), h = ((flat ? w * (1 + press(i / 30) * 0.08) : wide(i)) / 2) * k; return [p[0] + x * h, p[1] + y * h]; }), a = side(1), b = side(-1);
    if (line.closed && part >= 1) { const q = trace([{ points: a, closed: true }, { points: b.reverse(), closed: true }]); c.fill(q, "nonzero"); c.lineWidth = w * 0.7; c.stroke(trace([{ points: pts, closed: true }])); }
    else { c.fill(trace([{ points: [...a, ...b.reverse()], closed: true }])); if (!flat) for (const i of [0, pts.length - 1]) { c.beginPath(); c.arc(pts[i][0], pts[i][1], wide(i) / 2, 0, 7); c.fill(); } }
  } else if (brush === "brush") {
    const hairs = Math.min(26, Math.max(7, Math.round(w / 2)));
    for (let h = 0; h < hairs; h++) { const k = (h / (hairs - 1)) * 2 - 1, start = Math.floor(r() * 5), stop = pts.length - Math.floor(r() * r() * pts.length * 0.12), v = drift(r); c.globalAlpha = num(s.opacity, 1) * (0.45 + r() * 0.5); c.lineWidth = (w / hairs) * (1.1 + r() * 1.1); c.beginPath(); for (let i = start; i < stop; i++) { const [x, y] = normal(i), o = (k * wide(i)) / 2 + v(i / 20) * w * 0.05; if (i === start) c.moveTo(pts[i][0] + x * o, pts[i][1] + y * o); else c.lineTo(pts[i][0] + x * o, pts[i][1] + y * o); } c.stroke(); }
  } else {
    // Pencil, chalk and airbrush are thousands of grains.
    const soft = brush === "airbrush", per = brush === "pencil" ? w * 2.6 : brush === "chalk" ? w * 2.2 : w * 1.1, dot = brush === "pencil" ? 0.55 : brush === "chalk" ? 1.1 : 0.9, a = c.globalAlpha;
    for (let i = 0; i < pts.length - 1; i++) { const [x, y] = normal(i), h = wide(i) / 2; for (let k = 0; k < Math.min(160, per); k++) { const g = soft ? (r() + r() + r() - 1.5) * 1.6 : (r() + r() - 1) * (brush === "chalk" ? 1.15 : 1), f = r(), px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f + x * g * h, py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f + y * g * h, z = dot * (0.5 + r()); c.globalAlpha = a * (soft ? 0.16 : 0.25 + r() * 0.5); c.fillRect(px - z / 2, py - z / 2, z, z); } }
  }
  c.restore();
}

/** A shape filled the way a painter would. Everything stays inside the outline, except watercolor, which has an edge of its own. */
function fill(c: CanvasRenderingContext2D, look: Look, f: Any, seed: number) {
  const r = random(seed), kind = FILLS.includes(f.texture) ? f.texture : "flat", color = HEX.test(f.color) ? f.color : "#cccccc", path = trace(look), xs = look.flatMap((l) => l.points.map((p) => p[0])), ys = look.flatMap((l) => l.points.map((p) => p[1]));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, size = Math.max(w, h), a = num(f.opacity, 1);
  // "to" is a second color, "angle" where it lies: 0 right, 90 below. "round" lights it from a point like a ball.
  const turn = (num(f.angle, 90) * Math.PI) / 180, paint = () => { if (!HEX.test(f.to)) return color; const cx = x0 + w / 2, cy = y0 + h / 2, g = f.round === true ? c.createRadialGradient(cx - Math.cos(turn) * w * 0.22, cy - Math.sin(turn) * h * 0.22, size * 0.04, cx, cy, size * 0.62) : c.createLinearGradient(cx - (Math.cos(turn) * w) / 2, cy - (Math.sin(turn) * h) / 2, cx + (Math.cos(turn) * w) / 2, cy + (Math.sin(turn) * h) / 2); g.addColorStop(0, color); g.addColorStop(1, f.to); return g; };
  c.save(); c.globalAlpha *= a; c.fillStyle = paint();
  const base = c.globalAlpha, grains = (n: number, z: number, dark: string, low: number, high: number, where: (x: number, y: number) => number = () => 1) => { c.fillStyle = dark; for (let i = 0; i < Math.min(60000, n); i++) { const x = x0 + r() * w, y = y0 + r() * h; if (r() > where((x - x0) / (w || 1), (y - y0) / (h || 1))) continue; const q = z * (0.5 + r()); c.globalAlpha = base * (low + r() * (high - low)); c.fillRect(x, y, q, q); } };
  if (kind === "flat") c.fill(path, "evenodd");
  else if (kind === "watercolor") {
    // Thin washes that do not quite agree, darker where the water stopped.
    for (let k = 0; k < 5; k++) { const v = drift(r), u = drift(r), e = size * 0.012 * (1 + k * 0.35), q = trace(look.map((l) => { const n = l.points.length - 1; return { closed: true, points: l.points.map(([x, y], i): P => { const b = l.closed ? Math.min(1, Math.min(i, n - i) / 12) : 1; return [x + v(i / 9) * e * b, y + u(i / 9) * e * b]; }) }; })); c.globalAlpha = base * 0.24; c.fill(q, "evenodd"); if (k > 2) { c.globalAlpha = base * 0.2; c.lineWidth = Math.max(1, size * 0.006); c.strokeStyle = color; c.stroke(q); } }
    c.clip(path, "evenodd");
    for (let k = 0; k < 9; k++) { const x = x0 + r() * w, y = y0 + r() * h, q = size * (0.1 + r() * 0.25), g = c.createRadialGradient(x, y, 0, x, y, q); const light = k % 2; g.addColorStop(0, light ? "#ffffff" : color); g.addColorStop(1, light ? "#ffffff00" : `${color.length === 7 ? color : "#888888"}00`); c.globalAlpha = base * 0.16; c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }
    grains(size * 6, size * 0.003 + 0.4, "#ffffff", 0.05, 0.22);
  } else {
    if (kind === "gouache" || kind === "grain") { c.fill(path, "evenodd"); c.clip(path, "evenodd"); } else { if (HEX.test(f.under)) { c.fillStyle = f.under; c.fill(path, "evenodd"); c.fillStyle = paint(); } c.clip(path, "evenodd"); }
    if (kind === "gouache") {
      c.lineCap = "round";
      for (let k = 0; k < 46; k++) { const y = y0 + r() * h, x = x0 + r() * w, l = w * (0.2 + r() * 0.5); c.strokeStyle = r() < 0.5 ? "#ffffff" : "#000000"; c.globalAlpha = base * (0.015 + r() * 0.035); c.lineWidth = size * (0.01 + r() * 0.05); c.beginPath(); c.moveTo(x - l / 2, y + (r() - 0.5) * h * 0.08); c.quadraticCurveTo(x, y + (r() - 0.5) * h * 0.1, x + l / 2, y + (r() - 0.5) * h * 0.08); c.stroke(); }
      grains(size * 8, size * 0.002 + 0.5, "#000000", 0.02, 0.08);
    } else if (kind === "grain") {
      // Shade made of grains, thicker toward one side: the look of modern illustration.
      const dx = Math.cos(turn), dy = Math.sin(turn), dark = HEX.test(f.shade) ? f.shade : "#000000", much = num(f.amount, 0.6);
      grains(Math.min(60000, w * h * 0.16), Math.max(0.9, size * 0.0035), dark, 0.25, 0.7, (x, y) => much * Math.max(0, (x - 0.5) * dx + (y - 0.5) * dy + 0.25) ** 1.7 * 1.6);
    } else if (kind === "dots") { const q = num(f.gap, 14), z = num(f.width, q * 0.28), l = size * 1.5; for (let i = 0, y = -l / 2; y < l / 2; y += q * 0.87, i++) for (let x = -l / 2 + (i % 2 ? q / 2 : 0); x < l / 2; x += q) { c.beginPath(); c.arc(x0 + w / 2 + x, y0 + h / 2 + y, z, 0, 7); c.fill(); } }
    else {
      const q = num(f.gap, kind === "pencil" ? 4 : 11), l = size * 1.5, lines = (deg: number, n: number) => { c.save(); c.translate(x0 + w / 2, y0 + h / 2); c.rotate((deg * Math.PI) / 180); for (let y = -l / 2, i = 0; y < l / 2 && i < 500; y += q * (0.75 + r() * 0.5), i++) stroke(c, { closed: false, points: Array.from({ length: 41 }, (_, k): P => [-l / 2 + (l * k) / 40, y]) }, { brush: kind === "pencil" ? "pencil" : "ink", width: num(f.width, kind === "pencil" ? 3 : 2.2), color: HEX.test(f.color) ? f.color : "#1a1a1a", rough: 1, taper: 0 }, n + i, 1); c.restore(); };
      const deg = num(f.angle, 45); lines(deg, seed + 1); if (kind === "crosshatch") lines(deg + 82, seed + 999);
    }
  }
  c.restore();
}

/** Paper under everything: fibres and a little unevenness. */
function sheet(c: CanvasRenderingContext2D, w: number, h: number, p: Any) {
  const r = random(77), color = HEX.test(p.color) ? p.color : "#f6f1e7"; c.fillStyle = color; c.fillRect(0, 0, w, h);
  if (p.texture === false) return;
  for (let i = 0; i < Math.min(70000, (w * h) / 22); i++) { c.fillStyle = r() < 0.5 ? "#000000" : "#ffffff"; c.globalAlpha = 0.02 + r() * 0.05; const z = 0.6 + r() * 1.4; c.fillRect(r() * w, r() * h, z, z); }
  c.globalAlpha = 1;
}

export function draw(data: Any, canvas: HTMLCanvasElement): Omit<Mounted, "canvas" | "text"> {
  const issues: string[] = [], say = (s: string) => { if (issues.length < 6 && !issues.includes(s)) issues.push(s); }, seconds = Math.min(60, Math.max(0, num(data.seconds, 0))), box = list(data.size), W = num(box[0], 1000), H = num(box[1], 1000);
  let count = 0;
  const make = (n: Any, trail: string): Item | null => {
    if (!n || typeof n !== "object" || ++count > 1500) { if (count > 1500) say("there are more than 1500 pieces"); return null; }
    let shapes: Look | null = null; const name = n.id ? `"${n.id}"` : `piece ${trail}`;
    const look = (d: any) => { try { return sample(String(d)); } catch (e: any) { say(`${name} cannot be drawn: ${e.message}`); return null; } };
    if (n.path !== undefined) shapes = look(n.path);
    for (const k of ["fill", "stroke"]) if (typeof n[k] === "string") n[k] = n[k] === "none" ? undefined : { color: n[k] }; // as it is written in SVG
    for (const k of ["fill", "stroke"]) if (n[k]?.color !== undefined && !HEX.test(n[k].color)) say(`"${n[k].color}" is not a color, write it as #rrggbb`);
    if (n.stroke?.brush && !BRUSHES.includes(n.stroke.brush)) say(`"${n.stroke.brush}" is not a brush`);
    if (n.fill?.texture && !FILLS.includes(n.fill.texture)) say(`"${n.fill.texture}" is not a texture`);
    if (shapes && !n.stroke && !n.fill) say(`${name} has neither stroke nor fill`);
    const keys = list(n.move).filter((k) => k && typeof k.t === "number").map((k) => { if (k.ease && !EASE[k.ease]) say(`"${k.ease}" is not an ease`); const o: Key = { t: k.t, ease: EASE[k.ease] ?? EASE.smooth }; for (const p of ["turn", "opacity", "draw"]) if (typeof k[p] === "number") o[p] = k[p]; if (Array.isArray(k.at)) o.at = [num(k.at[0], 0), num(k.at[1], 0)]; if (k.scale !== undefined) o.scale = typeof k.scale === "number" ? [k.scale, k.scale] : [num(k.scale?.[0], 1), num(k.scale?.[1], 1)]; if (k.path !== undefined) o.look = look(k.path) ?? undefined; return o; }).sort((a, b) => a.t - b.t);
    return { n, seed: hash(trail + String(n.id ?? "")) % 1e6, keys, shapes, kids: list(n.parts).map((p, i) => make(p, `${trail}.${i + 1}`)).filter(Boolean) as Item[], kept: null, path: null };
  };
  const items = list(data.items).map((n, i) => make(n, String(i + 1))).filter(Boolean) as Item[];
  if (!items.length) say("the drawing has no items");
  let paper: HTMLCanvasElement | null = null, hits: { id: string; m: DOMMatrix; path: Path2D; fat: number }[] = [];
  const shapeAt = (i: Item, t: number): Look | null => {
    const l = i.keys.filter((k) => k.look); if (!l.length || !i.shapes) return i.shapes;
    let a: Look = i.shapes, at = 0; for (const k of l) { if (t < k.t) return between(a, k.look, k.ease(Math.max(0, (t - at) / (k.t - at || 1)))); a = k.look; at = k.t; } return a;
  };
  /** A piece as a picture of its own. It is painted once and moved around, unless it changes shape. */
  const picture = (i: Item, look: Look, part: number, t: number, k: number) => {
    const boil = i.n.boil === true || (data.boil === true && i.n.boil !== false) ? Math.floor(t * 8) % 3 : 0, moving = i.keys.some((x) => x.look), key = `${k.toFixed(3)} ${part.toFixed(4)} ${boil} ${moving ? t.toFixed(3) : ""}`;
    if (i.kept?.key === key) return i.kept;
    const pad = num(i.n.stroke?.width, 0) + (i.n.fill?.texture === "watercolor" ? 30 : 4), xs = look.flatMap((l) => l.points.map((p) => p[0])), ys = look.flatMap((l) => l.points.map((p) => p[1])), x = Math.min(...xs) - pad, y = Math.min(...ys) - pad, w = Math.max(...xs) + pad - x, h = Math.max(...ys) + pad - y, q = Math.min(k, 3000 / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w * q)); c.height = Math.max(1, Math.ceil(h * q));
    const g = c.getContext("2d")!; g.scale(q, q); g.translate(-x, -y);
    if (i.n.fill) { g.save(); if (part < 1 && i.n.stroke) g.globalAlpha = Math.max(0, part * 3 - 2); if (part >= 1 || i.n.stroke) fill(g, look, i.n.fill, i.seed + boil); else { g.beginPath(); g.rect(x, y, w * part, h); g.clip(); fill(g, look, i.n.fill, i.seed + boil); } g.restore(); }
    if (i.n.stroke) look.forEach((l, j) => stroke(g, l, i.n.stroke, i.seed + boil * 31 + j * 7, part));
    return (i.kept = Object.assign({ key, c, x, y }, { q }) as any);
  };
  const paint = (ms: number) => {
    const t = Number.isFinite(ms) ? Math.min(ms / 1000, seconds) : seconds, x = canvas.getContext("2d"); if (!x || !canvas.width) return;
    const cw = canvas.width, ch = canvas.height, k = data.fit === "cover" ? Math.max(cw / W, ch / H) : Math.min(cw / W, ch / H);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); hits = [];
    if (data.paper) { if (!paper || paper.width !== cw || paper.height !== ch) { paper = document.createElement("canvas"); paper.width = cw; paper.height = ch; sheet(paper.getContext("2d")!, cw, ch, data.paper); } x.drawImage(paper, 0, 0); }
    x.translate((cw - W * k) / 2, (ch - H * k) / 2); x.scale(k, k);
    const go = (i: Item, id: string) => {
      const n = i.n, at = track(i.keys, "at", t, [num(n.at?.[0], 0), num(n.at?.[1], 0)]), turn = track(i.keys, "turn", t, num(n.turn, 0)) + num(n.spin, 0) * t + num(n.sway?.by, 0) * Math.sin((t / Math.max(0.1, num(n.sway?.every, 2)) + num(n.sway?.from, 0)) * Math.PI * 2), sc = track(i.keys, "scale", t, typeof n.scale === "number" ? [n.scale, n.scale] : [num(n.scale?.[0], 1), num(n.scale?.[1], 1)]), o = track(i.keys, "opacity", t, num(n.opacity, 1)), part = Math.min(1, Math.max(0, track(i.keys, "draw", t, 1))), px = num(n.pivot?.[0], 0), py = num(n.pivot?.[1], 0);
      if (o <= 0.003 || part <= 0) return;
      const me = typeof n.id === "string" ? n.id : id;
      x.save(); x.globalAlpha *= Math.min(1, o); if (n.blend === "multiply" || n.blend === "screen") x.globalCompositeOperation = n.blend;
      x.translate(at[0] + px, at[1] + py); x.rotate((turn * Math.PI) / 180); x.scale(sc[0] || 1e-4, sc[1] || 1e-4); x.translate(-px, -py);
      // Parts marked "behind" lie under their parent, like the far arm of a figure.
      for (const c of i.kids) if (c.n.behind === true) go(c, me);
      const look = shapeAt(i, t);
      if (look) { const m = x.getTransform(), p: any = picture(i, look, part, t, Math.min(4, Math.max(0.05, Math.round(k * Math.max(1, ...[...i.keys.map((q) => Math.max(...(q.scale ?? [1])))]) * 20) / 20))); x.drawImage(p.c, p.x, p.y, p.c.width / p.q, p.c.height / p.q); if (me) hits.push({ id: me, m, path: trace(look), fat: n.fill ? 0 : num(n.stroke?.width, 6) + 14 }); }
      for (const c of i.kids) if (c.n.behind !== true) go(c, me);
      x.restore();
    };
    for (const i of items) go(i, "");
    x.setTransform(1, 0, 0, 1, 0, 0);
  };
  return { seconds, issues, ink: true, at: paint, ready: Promise.resolve(), end: () => { for (const i of items) i.kept = null; },
    pick: (px, py) => { const x = canvas.getContext("2d")!, X = px * canvas.width, Y = py * canvas.height; try { for (const h of [...hits].reverse()) { x.setTransform(h.m); x.lineWidth = h.fat; if (h.fat ? x.isPointInStroke(h.path, X, Y) : x.isPointInPath(h.path, X, Y, "evenodd")) return h.id; } return null; } finally { x.setTransform(1, 0, 0, 1, 0, 0); } } };
}
