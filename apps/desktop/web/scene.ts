// Draws the 3D scenes in a design. The scene is data that Claude writes; the only code that runs is this.
// Every frame is made from the time alone, so the preview, Claude's own check and the exported video are the same.
import * as T from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";

import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from "three-bvh-csg";
import { TessellateModifier } from "three/examples/jsm/modifiers/TessellateModifier.js";

import { partial, READY } from "../shared/scene.ts";
import { draw } from "./ink";
import { SURFACES, blob, surface } from "./surface";

type V3 = [number, number, number];
export type Any = Record<string, any>;
export type Mounted = { canvas: HTMLCanvasElement; text: string; seconds: number; ink?: boolean; at: (ms: number, fine?: number) => void; pick: (x: number, y: number) => string | null; issues: string[]; ready: Promise<unknown>; end: () => void };
type Live = Document & { __scenes?: Mounted[] };

const FINISH: Record<string, Any> = {
  matte: { roughness: 0.85 }, satin: { roughness: 0.45 }, gloss: { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 }, metal: { roughness: 0.32, metalness: 0.9, shine: 1.1 }, chrome: { roughness: 0.06, metalness: 1, shine: 1.5 },
  rubber: { roughness: 0.95 }, paper: { roughness: 1 }, glass: { roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.28 }, glow: { glow: 2.2 }, screen: { screen: true },
  velvet: { roughness: 1, sheen: 1, sheenRoughness: 0.35, velvet: true }, pearl: { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1, iridescence: 1, iridescenceIOR: 1.6 }, clay: { roughness: 0.78, sheen: 0.35, sheenRoughness: 0.6 }, wax: { roughness: 0.4, sheen: 0.7, sheenRoughness: 0.8, clearcoat: 0.25, clearcoatRoughness: 0.5 },
  crystal: { roughness: 0.03, transmission: 1, ior: 1.5, thickness: 0.6 }, liquid: { roughness: 0.02, transmission: 1, ior: 1.33, thickness: 1, tint: 0.9 },
};
const LIGHT: Record<string, { env: number; key: number; color: string; from: V3; rim: number; rimColor: string }> = {
  studio: { env: 0.5, key: 2.3, color: "#ffffff", from: [3, 6, 5], rim: 0.6, rimColor: "#ffffff" }, soft: { env: 0.8, key: 1.2, color: "#ffffff", from: [2, 7, 4], rim: 0.3, rimColor: "#ffffff" },
  dramatic: { env: 0.16, key: 4.2, color: "#fff4e6", from: [5, 5, 1.5], rim: 3, rimColor: "#9fc0ff" }, sunset: { env: 0.45, key: 3.2, color: "#ffb37a", from: [6, 2.6, 3], rim: 1.4, rimColor: "#b9a2ff" }, night: { env: 0.12, key: 1.3, color: "#a9c4ff", from: [-3, 6, 3], rim: 2.4, rimColor: "#5a8cff" },
};
export const EASE: Record<string, (t: number) => number> = {
  linear: (t) => t, in: (t) => t * t * t, out: (t) => 1 - (1 - t) ** 3, smooth: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), hold: (t) => (t < 1 ? 0 : 1),
  spring: (t) => (t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(11 * t)), soft: (t) => (t >= 1 ? 1 : 1 - Math.exp(-7 * t) * (1 + 5 * t)), snap: (t) => (t >= 1 ? 1 : 1 - 2 ** (-11 * t)),
  back: (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2, bounce: (t) => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375; },
};
export const num = (v: any, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or);
const v3 = (v: any, or: V3): V3 => (typeof v === "number" ? [v, v, v] : Array.isArray(v) ? [num(v[0], or[0]), num(v[1], or[1]), num(v[2], or[2])] : or);
export const list = (v: any): any[] => (Array.isArray(v) ? v : []);
export const HEX = /^#([\da-f]{3}|[\da-f]{6})$/i, OURS = /^\/brand\/[\w-]+\/[^/]+$/, RAD = Math.PI / 180, MOST = 4000;

// One renderer for everything on the page: browsers allow only a few, and a list of designs needs many.
let gl: T.WebGLRenderer | null = null, room: T.Texture | null = null;
function renderer() {
  if (!gl) {
    gl = new T.WebGLRenderer({ antialias: true, alpha: true });
    gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.toneMapping = T.NeutralToneMapping; gl.setPixelRatio(1);
    const p = new T.PMREMGenerator(gl); room = p.fromScene(new RoomEnvironment(), 0.04).texture; p.dispose();
  }
  return gl;
}
const kept = new Map<string, Promise<any>>();
const once = <R,>(key: string, get: () => Promise<R>): Promise<R> => { if (!kept.has(key)) { const p = get(); kept.set(key, p); p.catch(() => kept.delete(key)); if (kept.size > 80) kept.delete(kept.keys().next().value!); } return kept.get(key)!; };
const picture = (src: string) => once(src, () => new T.TextureLoader().loadAsync(src).then((t) => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }));
/** A drawing in the page as a picture. An SVG picture cannot reach the page's typefaces, so it brings along the ones it names. */
async function drawn(svg: Element) {
  const s = svg.cloneNode(true) as SVGSVGElement, [, , w, h] = (s.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number), k = 2048 / Math.max(w, h);
  if (!(k > 0 && Number.isFinite(k))) throw new Error("it needs a viewBox");
  s.removeAttribute("style"); s.removeAttribute("class"); s.setAttribute("width", String(w * k)); s.setAttribute("height", String(h * k));
  s.querySelectorAll("foreignObject, script").forEach((e) => e.remove());
  const text = s.outerHTML, css = await once("fonts", () => fetch("/design/fonts.css").then((r) => r.text()));
  const faces = (css.match(/@font-face\s*{[^}]*}/g) ?? []).filter((f) => text.includes(/font-family:\s*'([^']+)'/.exec(f)?.[1] ?? "\0") && (!/font-style:\s*italic/.test(f) || /italic/.test(text)));
  const own = await Promise.all(faces.map(async (f) => { const url = /url\(([^)]+)\)/.exec(f)![1]; return f.replace(url, await once(url, () => fetch(url).then((r) => r.blob()).then((b) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(b); })))); }));
  if (own.length) { const e = s.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "style"); e.textContent = own.join("\n"); s.prepend(e); }
  return picture(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(s))}`);
}
const model = (src: string) => once(src, () => new GLTFLoader().loadAsync(src).then((g) => {
  // Any model arrives at the same size, standing on the floor: 2 units on its longest side.
  const o = g.scene, b = new T.Box3().setFromObject(o), s = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3()), k = 2 / (Math.max(s.x, s.y, s.z) || 1), hold = new T.Group();
  o.scale.multiplyScalar(k); o.position.sub(new T.Vector3(c.x, b.min.y, c.z).multiplyScalar(k)); hold.add(o);
  hold.traverse((m: any) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.userData.shared = true; } });
  return hold;
}));
const kit = (src: string) => once(src, () => fetch(src).then((r) => { if (!r.ok) throw new Error("missing"); return r.json(); }));

const rounded = (w: number, h: number, r: number) => {
  const s = new T.Shape(), x = -w / 2, y = -h / 2; r = Math.max(0, Math.min(r, w / 2, h / 2));
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
};
/** Pictures cover a flat shape like CSS cover does. */
const flatUV = (g: T.BufferGeometry, w: number, h: number) => { const p = g.attributes.position, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / w + 0.5; uv[i * 2 + 1] = p.getY(i) / h + 0.5; } g.setAttribute("uv", new T.BufferAttribute(uv, 2)); return g; };

function shape(n: Any): T.BufferGeometry {
  const r = Math.abs(num(n.r, 0.5)), h = Math.abs(num(n.h, 1));
  switch (n.shape) {
    case "box": {
      const [w, hh, d] = v3(n.size, [1, 1, 1]).map((x) => Math.max(0.001, Math.abs(x))), round = Math.max(0, num(n.round, 0));
      if (!round) return new T.BoxGeometry(w, hh, d);
      if (n.corner !== "z") return new RoundedBoxGeometry(w, hh, d, 4, Math.min(round, w / 2, hh / 2, d / 2));
      // Like a phone: big round corners seen from the front, and a thin soft edge.
      const e = Math.min(d * 0.25, 0.02, round), g = new T.ExtrudeGeometry(rounded(w - 2 * e, hh - 2 * e, round - e), { depth: d - 2 * e, bevelEnabled: e > 0, bevelSize: e, bevelThickness: e, bevelSegments: 4, curveSegments: 16 });
      return g.translate(0, 0, -(d - 2 * e) / 2);
    }
    case "sphere": return new T.SphereGeometry(r, 48, 32);
    case "cylinder": return new T.CylinderGeometry(Math.abs(num(n.r2, r)), r, h, Math.round(Math.min(96, Math.max(3, num(n.sides, 48)))));
    case "cone": return new T.ConeGeometry(r, h, Math.round(Math.min(96, Math.max(3, num(n.sides, 48)))));
    case "torus": return new T.TorusGeometry(r, Math.abs(num(n.tube, 0.15)), 24, 72, num(n.arc, 360) * RAD);
    case "capsule": return new T.CapsuleGeometry(r, h, 12, 32);
    case "plane": { const s = list(n.size), w = Math.abs(num(s[0], 1)), hh = Math.abs(num(s[1], 1)); return flatUV(new T.ShapeGeometry(rounded(w, hh, num(n.round, 0)), 16), w, hh); }
    case "lathe": return toCreasedNormals(new T.LatheGeometry(list(n.points).slice(0, 200).map((p) => new T.Vector2(Math.abs(num(p?.[0], 0)), num(p?.[1], 0))), 96), 0.6);
    case "extrude": {
      const paths = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${String(n.path ?? "").replace(/[^\w\s.,+-]/g, "").slice(0, 20000)}"/></svg>`).paths, shapes = paths.flatMap((p) => SVGLoader.createShapes(p));
      if (!shapes.length) throw new Error("its path draws no closed shape");
      const bevel = num(n.bevel, 0), g = new T.ExtrudeGeometry(shapes, { depth: num(n.depth, 10), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 20 });
      // SVG counts down, 3D counts up. It arrives centred, with its longest side as "size".
      g.rotateX(Math.PI); g.computeBoundingBox(); const s = g.boundingBox!.getSize(new T.Vector3()), k = num(n.size, 1) / Math.max(s.x, s.y, 0.0001); return g.center().scale(k, k, k);
    }
    case "tube": { const p = list(n.points).slice(0, 200).map((x) => new T.Vector3(...v3(x, [0, 0, 0]))); if (p.length < 2) throw new Error("it needs at least two points"); return new T.TubeGeometry(new T.CatmullRomCurve3(p, n.closed === true, "catmullrom", 0.4), Math.min(400, p.length * 16), Math.abs(num(n.r, 0.05)), 14, n.closed === true); }
    case "blob": return blob(list(n.balls), num(n.blend, 0.15), num(n.detail, 1));
    default: throw new Error(`"${n.shape}" is not a shape`);
  }
}
const evaluator = new Evaluator(); evaluator.useGroups = false; evaluator.attributes = ["position", "normal"];
/** A shape after the work on it: bent, twisted, tapered or roughened, then cut, joined or trimmed with other shapes. */
function worked(n: Any): T.BufferGeometry {
  let g = shape(n);
  if (n.bend || n.twist || n.taper !== undefined || n.dents) {
    // Enough points for a smooth curve.
    g.computeBoundingBox(); const s0 = g.boundingBox!.getSize(new T.Vector3());
    if (!["sphere", "blob", "torus", "lathe", "tube", "capsule"].includes(n.shape)) g = new TessellateModifier(Math.max(s0.x, s0.y, s0.z) / 26, 6).modify(g);
    g.computeBoundingBox(); const b = g.boundingBox!, s = b.getSize(new T.Vector3()), p = g.attributes.position, h = s.y || 1, bend = num(n.bend, 0) * RAD, twist = num(n.twist, 0) * RAD, taper = num(n.taper, 1), dents = typeof n.dents === "number" ? n.dents : num(n.dents?.by, 0), wide = num(n.dents?.size, 0.4), v = new T.Vector3();
    if (n.dents) { g.computeVertexNormals(); }
    const nn = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const f = (v.y - b.min.y) / h;
      if (dents) { const q = v.clone().divideScalar(wide), d = (Math.sin(q.x * 3.1 + Math.sin(q.y * 2.3)) + Math.sin(q.y * 2.7 + Math.sin(q.z * 3.3)) + Math.sin(q.z * 2.9 + Math.sin(q.x * 2.1))) / 3; v.addScaledVector(new T.Vector3().fromBufferAttribute(nn, i), d * dents); }
      if (taper !== 1) { const k = mix(1, taper, f); v.x *= k; v.z *= k; }
      if (twist) { const a = twist * f, x = v.x, z = v.z; v.x = x * Math.cos(a) - z * Math.sin(a); v.z = x * Math.sin(a) + z * Math.cos(a); }
      if (bend) { const R = h / bend, a = f * bend, r = R - v.x; v.set(R - r * Math.cos(a), b.min.y + r * Math.sin(a), v.z); }
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g = toCreasedNormals(g, 0.7); g.computeBoundingBox();
  }
  const steps: [any[], any][] = [[list(n.join), ADDITION], [list(n.cut), SUBTRACTION], [list(n.keep), INTERSECTION]];
  if (steps.some(([l]) => l.length)) {
    if (n.shape === "plane") throw new Error("a flat plane cannot be cut; use a thin box");
    let a = new Brush(solid(g)); a.updateMatrixWorld();
    for (const [l, how] of steps) for (const o of l.slice(0, 24)) {
      const put = (q: Any) => { const b = new Brush(solid(worked(q))); b.position.set(...v3(q.at, [0, 0, 0])); const t = v3(q.turn, [0, 0, 0]); b.rotation.set(t[0] * RAD, t[1] * RAD, t[2] * RAD); b.scale.set(...v3(q.scale, [1, 1, 1])); b.updateMatrixWorld(); a = evaluator.evaluate(a, b, how); };
      // A row or ring of the same hole is written once.
      const c = Math.round(Math.min(40, num(o?.repeat?.count, 1))), ring = num(o?.repeat?.ring, 0), step = v3(o?.repeat?.step, [0, 0, 0]), at = v3(o?.at, [0, 0, 0]);
      for (let i = 0; i < c; i++) { const w = (i / c) * 2 * Math.PI, k = i - (c - 1) / 2; put(c < 2 ? o : { ...o, at: ring ? [at[0] + Math.cos(w) * ring, at[1], at[2] + Math.sin(w) * ring] : [at[0] + step[0] * k, at[1] + step[1] * k, at[2] + step[2] * k] }); }
    }
    g = a.geometry; if (!g.attributes.position?.count) throw new Error("nothing is left of it after cutting");
  }
  return g;
}
/** Cutting and melting takes time, and the same part is often used many times or drawn again after a change elsewhere. */
const forms = new Map<string, T.BufferGeometry>(), NOT = new Set(["id", "at", "turn", "scale", "color", "finish", "surface", "picture", "screen", "move", "spin", "parts", "opacity", "lamp", "wave", "repeat", "scatter", "curve", "use"]);
function form(n: Any) {
  if (n.shape === "tube") return worked(n); // it is drawn bit by bit, each on its own
  const key = JSON.stringify(Object.entries(n).filter(([k]) => !NOT.has(k))); let g = forms.get(key);
  if (g) forms.delete(key); else g = worked(n);
  forms.set(key, g); if (forms.size > 400) { const [k, old] = forms.entries().next().value!; forms.delete(k); old.dispose(); }
  return g;
}
/** Only what the cutting needs, and nothing twice. */
const solid = (g: T.BufferGeometry) => { const o = new T.BufferGeometry(); o.setAttribute("position", g.attributes.position.clone()); if (!g.attributes.normal) g.computeVertexNormals(); o.setAttribute("normal", g.attributes.normal.clone()); if (g.index) o.setIndex(g.index.clone()); return o; };
/** Words on a clear picture, for signs and labels inside the scene. */
function words(n: Any) {
  const c = document.createElement("canvas"), x = c.getContext("2d")!, lines = String(n.text ?? "").slice(0, 200).split("\n"), font = `${num(n.weight, 700)} 160px "${String(n.font ?? "Inter").replace(/[^\w ]/g, "")}", Inter, sans-serif`;
  x.font = font; c.width = Math.min(4096, Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width), 1)) + 24); c.height = Math.min(4096, lines.length * 184 + 24);
  x.font = font; x.fillStyle = HEX.test(n.color) ? n.color : "#111111"; x.textAlign = "center"; x.textBaseline = "middle"; lines.forEach((l, i) => x.fillText(l, c.width / 2, 12 + 92 + i * 184));
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const h = num(n.size, 0.3) * lines.length;
  return { map: t, w: (h * c.width) / c.height, h };
}

export type Key = { t: number; ease: (t: number) => number; [k: string]: any };
type Mover = { o: T.Object3D; at: V3; turn: V3; scale: V3; keys: Key[]; spin: V3 | null; mats: T.Material[]; draw: T.BufferGeometry | null; curve?: boolean };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The value of one property at a moment: only the keys that name it count. */
export function track(keys: Key[], k: string, t: number, rest: any) {
  let a: Key | null = null, b: Key | null = null;
  for (const x of keys) if (x[k] !== undefined) { if (x.t <= t) a = x; else { b = x; break; } }
  if (!a && !b) return rest;
  if (!a) return b![k]; if (!b) return a[k];
  const p = b.ease((t - a.t) / (b.t - a.t || 1)), x = a[k], y = b[k];
  return Array.isArray(x) ? x.map((v, i) => mix(v, y[i], p)) : mix(x, y, p);
}

/** Through all its places in one smooth curve, instead of stopping at each. */
function along(keys: Key[], t: number, rest: V3): V3 {
  const l = keys.filter((k) => k.at); if (l.length < 3) return track(keys, "at", t, rest);
  if (t <= l[0].t) return l[0].at; if (t >= l.at(-1)!.t) return l.at(-1)!.at;
  const i = l.findIndex((k) => k.t > t) - 1, a = l[i], b = l[i + 1], h = b.t - a.t || 1, u = (t - a.t) / h, p = l[i - 1] ?? a, n = l[i + 2] ?? b;
  const slope = (x: Key, y: Key, k: number) => (y.at[k] - x.at[k]) / (y.t - x.t || 1);
  return [0, 1, 2].map((k) => { const m0 = p === a ? 0 : slope(p, b, k) * h, m1 = n === b ? 0 : slope(a, n, k) * h, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a.at[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b.at[k] + (u3 - u2) * m1; }) as V3;
}
export const random = (seed: number) => { let s = (Math.round(seed) * 48271) % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
/** Many small things in the air. Where each one is follows from the time, so any frame can be drawn on its own. */
function particles(n: Any, color: (c: any, or: string) => string) {
  const count = Math.round(Math.min(3000, Math.max(1, num(n.count, 150)))), r = random(num(n.seed, 3)), size = num(n.size, 0.04), kind = String(n.kind ?? "dot"), flat = kind === "confetti", colors = (Array.isArray(n.colors) ? n.colors : [n.color ?? "#ffffff"]).map((c: any) => new T.Color(color(c, "#ffffff")));
  const geo = flat ? new T.PlaneGeometry(size, size * 1.7) : kind === "cube" ? new T.BoxGeometry(size, size, size) : new T.SphereGeometry(size / 2, 10, 8), mat = kind === "spark" ? new T.MeshBasicMaterial({ toneMapped: false }) : new T.MeshStandardMaterial({ roughness: flat ? 0.5 : 0.7, side: T.DoubleSide }), mesh = new T.InstancedMesh(geo, mat, count);
  mesh.userData.loose = true; mesh.frustumCulled = false; mesh.castShadow = kind !== "spark";
  const area = v3(n.area, [0, 0, 0]), speed = v3(n.speed, [0, 1, 0]), spread = num(n.spread, 0.5), pull = num(n.gravity, flat ? 1.2 : 0), life = Math.max(0.1, num(n.life, 2)), start = num(n.start, 0), long = Math.max(0, num(n.for, 0)), loop = n.loop === true, drag = Math.max(0, num(n.drag, flat ? 1.4 : 0.2));
  const all = Array.from({ length: count }, (_, i) => { const u = r() * 2 - 1, a = r() * 2 * Math.PI, q = Math.sqrt(1 - u * u), s = spread * (0.4 + r() * 0.9); mesh.setColorAt(i, colors[i % colors.length]); return { at: [(r() - 0.5) * area[0], (r() - 0.5) * area[1], (r() - 0.5) * area[2]], v: [speed[0] * (0.7 + r() * 0.6) + q * Math.cos(a) * s, speed[1] * (0.7 + r() * 0.6) + u * s, speed[2] * (0.7 + r() * 0.6) + q * Math.sin(a) * s], born: start + r() * (loop ? life : long), life: life * (0.7 + r() * 0.3), spin: [r() * 9 - 4.5, r() * 9 - 4.5, r() * 9], k: 0.6 + r() * 0.8 }; });
  const o = new T.Object3D();
  return { mesh, at: (t: number) => {
    all.forEach((p, i) => {
      let a = t - p.born; if (loop) a = t < start ? -1 : ((((t - p.born) % life) + life) % life) * (p.life / life);
      const on = a >= 0 && a < p.life, f = drag ? (1 - Math.exp(-drag * a)) / drag : a, fade = Math.min(1, a / 0.12, (p.life - a) / (p.life * 0.35));
      if (on) { o.position.set(p.at[0] + p.v[0] * f + (flat ? Math.sin(a * 4 + i) * 0.06 : 0), p.at[1] + p.v[1] * f - (pull * a * (drag ? f : a)) / 2, p.at[2] + p.v[2] * f); o.rotation.set(p.spin[0] * a, p.spin[1] * a, p.spin[2] * a); }
      o.scale.setScalar(on ? Math.max(1e-4, p.k * fade) : 1e-4); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  } };
}
/** Cloth, flags, water: a shape whose points ride on waves. "hold" is the side that stays still. */
function waving(x: T.Mesh, w: Any) {
  let g = x.geometry; g.computeBoundingBox(); const s = g.boundingBox!.getSize(new T.Vector3());
  g = new TessellateModifier(Math.max(s.x, s.y, s.z) / 40, 7).modify(g); g = mergeVertices(g.deleteAttribute("normal"), 1e-4); g.computeVertexNormals(); g.computeBoundingBox(); x.geometry = g;
  const b = g.boundingBox!.clone(), p = g.attributes.position, rest = (p.array as Float32Array).slice(), by = num(w.by, 0.08), size = Math.max(0.05, num(w.size, 0.8)), speed = num(w.speed, 1), hold = String(w.hold ?? ""), axis = s.z <= s.y && s.z <= s.x ? 2 : s.y <= s.x ? 1 : 0;
  let was = NaN;
  return (t: number) => {
    if (t === was) return; was = t;
    for (let i = 0; i < p.count; i++) {
      const q = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], u = q[axis === 0 ? 2 : 0], v = q[axis === 1 ? 2 : 1], k = hold === "left" ? (q[0] - b.min.x) / (s.x || 1) : hold === "right" ? (b.max.x - q[0]) / (s.x || 1) : hold === "top" ? (b.max.y - q[1]) / (s.y || 1) : hold === "bottom" ? (q[1] - b.min.y) / (s.y || 1) : 1;
      q[axis] += by * k * (Math.sin((u / size) * 6.28 - t * speed * 6.28) + 0.45 * Math.sin((v / size) * 5.1 + u * 3 - t * speed * 4.4));
      p.setXYZ(i, q[0], q[1], q[2]);
    }
    p.needsUpdate = true; g.computeVertexNormals();
  };
}

let speck: HTMLCanvasElement | null = null;
const noise = () => { if (!speck) { speck = document.createElement("canvas"); speck.width = speck.height = 256; const x = speck.getContext("2d")!, d = x.createImageData(256, 256), r = random(5); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 70 + r() * 116; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); } return speck; };
function build(data: Any, canvas: HTMLCanvasElement, text: string, redraw: () => void): Omit<Mounted, "canvas" | "text"> {
  const scene = new T.Scene(), issues: string[] = [], jobs: Promise<unknown>[] = [], movers: Mover[] = [], flows: ((t: number) => void)[] = [], waves: ((t: number) => void)[] = [], named = new Map<string, T.Object3D>(), junk: { dispose: () => void }[] = [];
  const say = (s: string) => { if (issues.length < 6 && !issues.includes(s)) issues.push(s); };
  const seconds = Math.min(15, Math.max(0, num(data.seconds, 0)));
  let count = 0, over = false;

  const color = (c: any, or: string) => (HEX.test(c) ? c : (c !== undefined && say(`the color ${JSON.stringify(c)} must look like #2563eb`), or));
  const material = (n: Any, screen: any) => {
    if (n.finish && !FINISH[n.finish]) say(`"${n.finish}" is not a finish`);
    const { glow, shine, velvet, tint, screen: lit, ...f } = FINISH[n.finish] ?? FINISH.satin, base = color(n.color, "#d8dade"), src = n.screen === true ? screen ?? n.picture : n.picture;
    const m: any = lit || src && n.shape === "plane" && !n.finish ? new T.MeshBasicMaterial({ color: base, toneMapped: false }) : new T.MeshPhysicalMaterial({ color: base, ...f, ...(glow ? { emissive: base, emissiveIntensity: glow } : {}) });
    if (velvet) m.sheenColor = new T.Color(base).lerp(new T.Color("#ffffff"), 0.45);
    if (n.finish === "clay" || n.finish === "wax") m.sheenColor = new T.Color(base).lerp(new T.Color("#ffd9c0"), 0.35);
    if (tint) { m.attenuationColor = new T.Color(base); m.attenuationDistance = tint; m.color.set("#ffffff"); }
    if (n.surface && !m.isMeshBasicMaterial) { const w = typeof n.surface === "string" ? { type: n.surface } : n.surface; if (!SURFACES.includes(w.type)) say(`"${w.type}" is not a surface. Use ${SURFACES.join(", ")}`); else surface(m, w, base); }
    if (shine) { renderer(); m.envMap = room; m.envMapIntensity = shine; }
    if (n.shape === "plane") m.side = T.DoubleSide;
    if (num(n.opacity, 1) < 1) { m.transparent = true; m.opacity = Math.max(0, n.opacity); }
    m.userData.opacity = m.opacity; m.userData.clear = m.transparent;
    if (src) {
      // "#id" is a drawing in the page; a saved object carries its drawings inside it.
      const mine = typeof src === "string" && /^(#|<svg)/.test(src), svg = !mine ? null : src[0] === "#" ? canvas.ownerDocument.getElementById(src.slice(1)) : new DOMParser().parseFromString(src, "text/html").querySelector("svg"), called = mine && src[0] === "<" ? "in a saved object" : src;
      if (mine ? svg?.tagName.toLowerCase() !== "svg" : !OURS.test(src)) say(mine ? `there is no <svg> for the picture ${called}` : `the picture ${src} must be a drawing in the page ("#id") or one of the product's pictures`);
      else jobs.push((svg ? drawn(svg) : picture(src)).then((t) => {
        const map = t.clone(); junk.push(map); const w = (t.image as any).width || 1, h = (t.image as any).height || 1, s = list(n.size), want = n.shape === "plane" ? num(s[0], 1) / num(s[1], 1) : w / h, have = w / h;
        // Tall screenshots keep their top, where the title is.
        if (have > want) { map.repeat.set(want / have, 1); map.offset.set((1 - want / have) / 2, 0); } else { map.repeat.set(1, have / want); map.offset.set(0, 1 - have / want); }
        map.needsUpdate = true; m.map = map; if (m.isMeshBasicMaterial || !HEX.test(n.color)) m.color.set("#ffffff"); m.needsUpdate = true;
      }, (e) => say(svg ? `the drawing ${called} cannot be shown${e?.message ? `: ${e.message}` : ", its SVG has a mistake"}` : `the picture ${src} is missing`)));
    }
    junk.push(m); return m as T.Material;
  };

  const make = (n: Any, into: T.Object3D, depth: number, screen: any, trail: string[]): void => {
    if (!n || typeof n !== "object") return;
    if (++count > MOST) { if (!over) say(`there are more than ${MOST} parts; use fewer or simpler ones`); over = true; return; }
    if (depth > 12) return say("parts are nested too deep");
    const g = new T.Group(), at = v3(n.at, [0, 0, 0]), turn = v3(n.turn, [0, 0, 0]), scale = v3(n.scale, [1, 1, 1]), mats: T.Material[] = [];
    let draw: T.BufferGeometry | null = null;
    g.position.set(...at); g.rotation.set(turn[0] * RAD, turn[1] * RAD, turn[2] * RAD); g.scale.set(...scale);
    if (typeof n.id === "string") { g.userData.id = n.id; if (!named.has(n.id)) named.set(n.id, g); }
    into.add(g);
    if (n.shape === "particles") { const p = particles(n, color); junk.push(p.mesh.geometry, p.mesh.material as T.Material, p.mesh); g.add(p.mesh); flows.push(p.at); }
    else if (n.shape === "text") { const w = words(n), m = new T.MeshBasicMaterial({ map: w.map, transparent: true, side: T.DoubleSide, toneMapped: false }), q = new T.PlaneGeometry(w.w, w.h); m.userData.opacity = 1; m.userData.clear = true; junk.push(w.map, m, q); mats.push(m); g.add(new T.Mesh(q, m)); }
    else if (n.shape) try {
      const q = form(n), m = material(n, screen), x = new T.Mesh(q, m); if (n.shape === "tube") junk.push(q); mats.push(m);
      x.castShadow = n.finish !== "glass" && n.finish !== "glow"; x.receiveShadow = true; g.add(x);
      if (n.shape === "tube") draw = q;
      if (n.wave && typeof n.wave === "object") { waves.push(waving(x, n.wave)); junk.push(x.geometry); }
      if (n.finish === "glow" && n.lamp) { const l = new T.PointLight(color(n.color, "#ffffff"), num(n.lamp, 1) * 6, 0, 2); g.add(l); }
    } catch (e: any) { say(`${n.id ? `"${n.id}"` : `a ${n.shape}`} cannot be drawn: ${e.message}`); }
    const inner = n.picture && !n.shape ? n.picture : screen;
    if (n.use) {
      const own = data.objects?.[n.use] ?? READY[n.use];
      if (trail.includes(n.use)) say(`"${n.use}" uses itself`);
      else if (own) { for (const p of list(own.parts)) make(p, g, depth + 1, inner, [...trail, n.use]); }
      else if (OURS.test(n.use) && /\.glb$/i.test(n.use)) jobs.push(model(n.use).then((o) => { const c = o.clone(true); c.traverse((x: any) => { if (x.isMesh) { x.material = x.material.clone(); x.material.userData = { opacity: x.material.opacity, clear: x.material.transparent }; mats.push(x.material); junk.push(x.material); } }); g.add(c); }, () => say(`the 3D file ${n.use} cannot be opened`)));
      else if (OURS.test(n.use) && /\.3d\.json$/i.test(n.use)) jobs.push(kit(n.use).then((o) => { const more: Any[] = list(o.parts); for (const p of more) make(p, g, depth + 1, inner, [...trail, n.use]); }, () => say(`the 3D object ${n.use} is missing`)));
      else say(`there is no object called "${n.use}"`);
    }
    for (const p of list(n.parts)) make(p, g, depth + 1, inner, trail);
    if (n.scatter && typeof n.scatter === "object") {
      // Copies thrown about by hand: over a floor, inside a box, or around a ball.
      const z = n.scatter, r = random(num(z.seed, 1)), many = Math.round(Math.min(600, Math.max(1, num(z.count, 20)))), [w, h, d] = v3(z.area, [2, 0, 2]), ball = num(z.ball, 0), sizes = Array.isArray(z.scale) ? z.scale : [0.7, 1.3], lean = v3(z.turn, [0, 360, 0]), one = { ...n, scatter: undefined, repeat: undefined, at: undefined, turn: undefined, scale: undefined, move: undefined, spin: undefined, id: undefined };
      g.remove(...g.children); mats.length = 0; draw = null;
      for (let i = 0; i < many; i++) { const o = new T.Group(), k = num(sizes[0], 1) + (num(sizes[1], 1) - num(sizes[0], 1)) * r(); if (ball) { const u = r() * 2 - 1, a = r() * 7, q = Math.sqrt(1 - u * u); o.position.set(q * Math.cos(a) * ball, u * ball, q * Math.sin(a) * ball); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), o.position.clone().normalize()); } else { o.position.set((r() - 0.5) * w, (r() - 0.5) * h, (r() - 0.5) * d); o.rotation.set((r() - 0.5) * lean[0] * RAD, (r() - 0.5) * lean[1] * RAD, (r() - 0.5) * lean[2] * RAD); } o.scale.setScalar(k); g.add(o); make(one, o, depth + 1, screen, trail); }
    }
    const again = n.scatter ? null : n.repeat;
    if (again && typeof again === "object") {
      // Copies in a row or grid (count + step), or around a ring.
      const many = typeof again.count === "number", c = (many ? [again.count, 1, 1] : v3(again.count, [1, 1, 1])).map((x: number) => Math.min(120, Math.max(1, Math.round(x)))), step = v3(again.step, [1, 1, 1]), ring = num(again.ring, 0);
      if (many && Array.isArray(again.step)) c[1] = c[2] = 1;
      const one = { ...n, repeat: undefined, at: undefined, turn: undefined, scale: undefined, move: undefined, spin: undefined, id: undefined }, put = (at: V3, turn = 0) => { const h = new T.Group(); h.position.set(...at); h.rotation.y = turn; g.add(h); make(one, h, depth + 1, screen, trail); };
      g.remove(...g.children); mats.length = 0; draw = null;
      if (ring) for (let i = 0; i < c[0]; i++) { const w = (i / c[0]) * 2 * Math.PI; put([Math.cos(w) * ring, 0, Math.sin(w) * ring], -w); }
      // A plain number with a direction is a line along it.
      else if (many) for (let i = 0; i < c[0]; i++) { const k = i - (c[0] - 1) / 2; put(Array.isArray(again.step) ? [k * step[0], k * step[1], k * step[2]] : [k * step[0], 0, 0]); }
      else for (let i = 0; i < c[0]; i++) for (let j = 0; j < c[1]; j++) for (let k = 0; k < c[2]; k++) put([(i - (c[0] - 1) / 2) * step[0], (j - (c[1] - 1) / 2) * step[1], (k - (c[2] - 1) / 2) * step[2]]);
    }
    const keys = list(n.move).filter((k) => k && typeof k.t === "number").map((k) => { if (k.ease && !EASE[k.ease]) say(`"${k.ease}" is not an ease`); const o: Key = { t: k.t, ease: EASE[k.ease] ?? EASE.smooth }; if (k.at) o.at = v3(k.at, at); if (k.turn) o.turn = v3(k.turn, turn); if (k.scale !== undefined) o.scale = v3(k.scale, scale); if (k.opacity !== undefined) o.opacity = num(k.opacity, 1); if (k.draw !== undefined) o.draw = num(k.draw, 1); return o; }).sort((a, b) => a.t - b.t);
    if (keys.length || n.spin) movers.push({ o: g, at, turn, scale, keys, spin: n.spin ? v3(n.spin, [0, 0, 0]) : null, mats, draw, curve: n.curve === true });
  };
  const world = new T.Group(); scene.add(world);
  for (const n of list(data.items)) make(n, world, 0, null, []);

  const L = LIGHT[data.light] ?? LIGHT.studio; if (data.light && !LIGHT[data.light]) say(`"${data.light}" is not a light`);
  const key = new T.DirectionalLight(L.color, L.key), rim = new T.DirectionalLight(L.rimColor, L.rim);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 6; key.shadow.normalBias = 0.02; key.shadow.bias = -0.0002; scene.add(key, key.target, rim, rim.target);
  // A wide soft light from right above: it draws the dark patch under a thing that makes it stand on the floor.
  const top = new T.DirectionalLight("#ffffff", 0.5); top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 14; top.shadow.normalBias = 0.03; scene.add(top, top.target);
  // Lamps of its own: a beam from somewhere onto something.
  const beams = list(data.lights).slice(0, 4).map((l) => { const s = new T.SpotLight(color(l?.color, "#ffffff"), num(l?.power, 1) * 40, 0, Math.min(80, Math.max(3, num(l?.angle, 30))) * RAD, num(l?.soft, 0.6), 2); s.position.set(...v3(l?.from, [2, 4, 2])); s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.normalBias = 0.03; s.shadow.radius = 5; scene.add(s, s.target); return { s, to: l?.to, home: s.position.clone() }; });
  scene.environmentIntensity = num(data.ambient, L.env); if (data.sun !== undefined) key.intensity = num(data.sun, L.key);
  if (data.background) scene.background = new T.Color(color(data.background, "#ffffff"));
  let floor: T.Mesh | null = null;
  if (data.floor !== false && data.floor !== null) {
    // The floor keeps exactly the color it was given; only shadows darken it.
    const plain = HEX.test(data.floor), m = new T.ShadowMaterial({ opacity: data.light === "night" || data.light === "dramatic" ? 0.5 : 0.3 }), q = new T.PlaneGeometry(400, 400);
    floor = new T.Mesh(q, m); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; junk.push(q, m); scene.add(floor);
    if (plain) { const c = new T.MeshBasicMaterial({ color: data.floor, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), base = new T.Mesh(q, c); m.transparent = true; junk.push(c); floor.add(base); }
    // A colored floor meets the background without a hard line.
    if (plain && data.background) scene.fog = new T.Fog(data.background, 14, 42);
  }

  const pose = (t: number) => { for (const f of flows) f(t); for (const f of waves) f(t); for (const m of movers) {
    const at = m.curve ? along(m.keys, t, m.at) : track(m.keys, "at", t, m.at), turn = track(m.keys, "turn", t, m.turn), scale = track(m.keys, "scale", t, m.scale), s = m.spin ?? [0, 0, 0];
    m.o.position.set(at[0], at[1], at[2]); m.o.rotation.set((turn[0] + s[0] * t) * RAD, (turn[1] + s[1] * t) * RAD, (turn[2] + s[2] * t) * RAD); m.o.scale.set(scale[0] || 1e-4, scale[1] || 1e-4, scale[2] || 1e-4);
    const o = track(m.keys, "opacity", t, null);
    if (o !== null) { m.o.visible = o > 0.004; m.o.traverse((x: any) => { if (x.isMesh) { const k = x.material; k.transparent = k.userData.clear || o < 1; k.opacity = (k.userData.opacity ?? 1) * o; x.castShadow = o > 0.5 && !k.userData.clear; } }); }
    if (m.draw) { const d = track(m.keys, "draw", t, 1), n = m.draw.index!.count; m.draw.setDrawRange(0, Math.floor((n * Math.min(1, Math.max(0, d))) / 84) * 84); }
  } };

  // The camera is told what to look at and from which side; the distance follows from the size of the frame.
  const cam = new T.PerspectiveCamera(30, 1, 0.05, 200), shots = list(data.camera).filter((k) => k && typeof k === "object").map((k) => ({ ...k, t: num(k.t, 0) })).sort((a, b) => a.t - b.t);
  if (!shots.length) shots.push({ t: 0 });
  /** The corners of every visible part of what the camera looks at: its true outline, not a ball around it. */
  const corners = (on: any): T.Vector3[] => {
    const target = on === undefined || on === "all" ? world : named.get(on), out: T.Vector3[] = [];
    if (!target) say(`the camera looks at "${on}", which is not there`);
    const walk = (o: any) => {
      if (!o.visible || o.userData.loose) return;
      if (o.isMesh) { const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); const { min, max } = g.boundingBox; for (let i = 0; i < 8; i++) out.push(new T.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld)); }
      o.children.forEach(walk);
    };
    walk(target ?? world);
    return out;
  };
  const fits = new Map<string, Key[]>();
  /** For one frame shape: where to look and how far to stand, so that it just fits. */
  const views = (aspect: number): Key[] => {
    const id = aspect.toFixed(3), had = fits.get(id); if (had) return had;
    const out = shots.map((k) => {
      pose(k.t); world.updateMatrixWorld(true);
      let pts = Array.isArray(k.on) ? [-0.8, 0.8].flatMap((d) => [0, 1, 2].map((i) => new T.Vector3(...v3(k.on, [0, 0, 0])).setComponent(i, v3(k.on, [0, 0, 0])[i] + d))) : corners(k.on);
      if (!pts.length) pts = [new T.Vector3(-0.7, 0, -0.7), new T.Vector3(0.7, 1.4, 0.7)];
      const around = num(k.around, 25), up = Math.min(89, Math.max(-89, num(k.up, 12))), lens = Math.min(90, Math.max(8, num(k.lens, 28))), a = around * RAD, u = up * RAD;
      const back = new T.Vector3(Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)), right = new T.Vector3(Math.cos(a), 0, -Math.sin(a)), high = back.clone().cross(right);
      const ty = Math.tan((lens * RAD) / 2) * 0.86, tx = ty * aspect, p = pts.map((v) => [v.dot(right), v.dot(high), v.dot(back)]);
      let cx = 0, cy = 0, d = 1;
      const mid = Math.max(...p.map((q) => q[2]));
      // The middle of the outline depends a little on the distance, and the other way round: a few rounds settle it.
      for (let i = 0; i < 6; i++) { d = Math.max(...p.map((q) => q[2] - mid + Math.max(Math.abs(q[0] - cx) / tx, Math.abs(q[1] - cy) / ty)), 0.2); const at = (q: number[], n: number, c: number) => (q[n] - c) / (d + mid - q[2]); const xs = p.map((q) => at(q, 0, cx)), ys = p.map((q) => at(q, 1, cy)); cx += ((Math.min(...xs) + Math.max(...xs)) / 2) * d; cy += ((Math.min(...ys) + Math.max(...ys)) / 2) * d; }
      const look = right.clone().multiplyScalar(cx).addScaledVector(high, cy).addScaledVector(back, mid);
      if (k.ease && !EASE[k.ease]) say(`"${k.ease}" is not an ease`);
      return { t: k.t, ease: EASE[k.ease] ?? EASE.smooth, look: look.toArray(), dist: d / Math.max(0.05, num(k.zoom, 1)), around, up, x: num(k.x, 0), y: num(k.y, 0), lens, blur: Math.min(1, Math.max(0, num(k.blur, 0))), shake: Math.min(1, Math.max(0, num(k.shake, 0))) };
    });
    fits.set(id, out); return out;
  };
  const aim = () => {
    fits.clear();
    pose(seconds); world.updateMatrixWorld(true); const all = new T.Box3().setFromObject(world), s = all.isEmpty() ? new T.Sphere(new T.Vector3(), 1) : all.getBoundingSphere(new T.Sphere()), R = Math.min(30, Math.max(s.radius, 0.5)) * 1.4, d = new T.Vector3(...L.from).normalize();
    key.target.position.copy(s.center); key.position.copy(s.center).addScaledVector(d, R * 3); Object.assign(key.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.01, far: R * 7 }); key.shadow.camera.updateProjectionMatrix();
    rim.target.position.copy(s.center); rim.position.copy(s.center).add(new T.Vector3(-L.from[0], L.from[1] * 0.6, -L.from[2] - 2).multiplyScalar(R));
    top.target.position.copy(s.center); top.position.copy(s.center).add(new T.Vector3(0.01, R * 3, 0)); Object.assign(top.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.01, far: R * 7 }); top.shadow.camera.updateProjectionMatrix();
    if (floor) floor.position.y = num(data.floorAt, 0);
  };
  const F = new T.Vector3(), side = new T.Vector3(), high = new T.Vector3(), ahead = new T.Vector3();
  /** `j` is one of many slightly different views of the same moment; together they make soft edges, soft shadows and depth of field. */
  const place = (t: number, j?: { px: number; py: number; lx: number; ly: number }) => {
    const aspect = canvas.width / canvas.height, v = views(aspect), g = (k: string) => track(v, k, t, 0), lens = g("lens"), dist = g("dist"), a = g("around") * RAD, u = g("up") * RAD, look = g("look"), shake = g("shake");
    cam.fov = lens; cam.aspect = aspect; cam.near = dist / 100; cam.far = dist * 20 + 100; if (scene.fog) Object.assign(scene.fog, { near: dist * 1.6, far: dist * 5 });
    // x and y move the thing off the middle, in halves of the frame, to leave room for words.
    cam.setViewOffset(canvas.width, canvas.height, (-g("x") * canvas.width) / 2 + (j?.px ?? 0), (g("y") * canvas.height) / 2 + (j?.py ?? 0), canvas.width, canvas.height);
    cam.position.set(look[0] + dist * Math.sin(a) * Math.cos(u), look[1] + dist * Math.sin(u), look[2] + dist * Math.cos(a) * Math.cos(u)); if (floor && u > 0) cam.position.y = Math.max(cam.position.y, floor.position.y + 0.02 * dist);
    F.set(look[0], look[1], look[2]);
    if (shake) { const s = shake * dist * 0.02; F.x += s * (Math.sin(t * 7.3) + Math.sin(t * 12.1 + 1)) * 0.5; F.y += s * (Math.sin(t * 8.7 + 2) + Math.sin(t * 13.9)) * 0.5; }
    cam.lookAt(F); cam.updateMatrixWorld();
    const blur = g("blur");
    if (j && blur) {
      // The lens has a width: every view starts from another point of it and meets the others where it is sharp.
      const on = shots.findLast((k) => k.t <= t && k.focus !== undefined)?.focus, q = on !== undefined && named.get(on);
      cam.getWorldDirection(ahead); let d = dist; if (q) { const c = new T.Box3().setFromObject(q).getCenter(new T.Vector3()); d = Math.max(cam.near * 2, c.sub(cam.position).dot(ahead)); }
      side.setFromMatrixColumn(cam.matrixWorld, 0); high.setFromMatrixColumn(cam.matrixWorld, 1); F.copy(cam.position).addScaledVector(ahead, d); const w = blur * dist * 0.045;
      cam.position.addScaledVector(side, j.lx * w).addScaledVector(high, j.ly * w); cam.lookAt(F);
    }
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  };
  for (const k of shots) if (k.focus !== undefined && !named.has(k.focus)) say(`the camera focuses on "${k.focus}", which is not there`);
  const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const disk = (u: number, v: number): [number, number] => { const r = Math.sqrt(u), a = v * 2 * Math.PI; return [r * Math.cos(a), r * Math.sin(a)]; };
  const moving = seconds > 0, keyAt = new T.Vector3(), topAt = new T.Vector3(); let pile: HTMLCanvasElement | null = null;
  let now = seconds * 1000;
  /** `fine`: how many views are laid over each other. 1 is quick, for playing; a film uses 12. */
  const paint = (ms: number, fine = 1) => {
    const t = Number.isFinite(ms) ? Math.min(ms / 1000, seconds) : seconds, w = canvas.width, h = canvas.height, x = canvas.getContext("2d"), n = Math.max(1, Math.min(64, Math.round(fine))); now = ms;
    if (!x || !w || !h) return;
    const g = renderer(); scene.environment = room; g.setSize(w, h, false);
    for (const b of beams) { const q = typeof b.to === "string" ? named.get(b.to) : null; if (q) new T.Box3().setFromObject(q).getCenter(b.s.target.position); else b.s.target.position.set(...v3(b.to, [0, 0.5, 0])); }
    let o: CanvasRenderingContext2D = x;
    if (n > 1) { pile ??= document.createElement("canvas"); if (pile.width !== w || pile.height !== h) { pile.width = w; pile.height = h; } o = pile.getContext("2d", { colorType: "float16" } as any)! as CanvasRenderingContext2D; }
    o.globalCompositeOperation = "source-over"; o.globalAlpha = 1; o.clearRect(0, 0, w, h);
    if (n > 1) { o.globalCompositeOperation = "lighter"; o.globalAlpha = 1 / n; }
    const reach = key.position.distanceTo(key.target.position), high0 = top.position.distanceTo(top.target.position);
    keyAt.copy(key.position); topAt.copy(top.position);
    for (let i = 0; i < n; i++) {
      if (n === 1) { place(t); pose(t); }
      else {
        const k = i + 1, [lx, ly] = disk(halton(k, 5), halton(k, 7)), [sx, sy] = disk(halton(k, 3), halton(k, 11)), [ax, az] = disk(halton(k, 2) * 0.62, halton(k, 13));
        // A shutter that is open for half of a frame gives real motion blur; at rest there is none.
        const s = moving && Number.isFinite(ms) && t < seconds ? Math.max(0, t + (i / n - 0.5) / 60) : t;
        pose(s); world.updateMatrixWorld(true); place(s, { px: halton(k, 2) - 0.5, py: halton(k, 3) - 0.5, lx, ly });
        key.position.set(keyAt.x + sx * reach * 0.05, keyAt.y + sy * reach * 0.05, keyAt.z - sx * reach * 0.03);
        // The light from above comes from the whole sky, one direction at a time: corners and gaps get darker by themselves.
        top.position.set(topAt.x + ax * high0, top.target.position.y + Math.sqrt(1 - ax * ax - az * az) * high0, topAt.z + az * high0);
        for (const b of beams) b.s.position.set(b.home.x + sx * 0.08, b.home.y, b.home.z + sy * 0.08);
      }
      g.render(scene, cam); o.drawImage(g.domElement, 0, 0, w, h);
    }
    key.position.copy(keyAt); top.position.copy(topAt); for (const b of beams) b.s.position.copy(b.home);
    if (n > 1) { place(t); pose(t); x.globalCompositeOperation = "source-over"; x.globalAlpha = 1; x.clearRect(0, 0, w, h); x.drawImage(pile!, 0, 0); }
    const bloom = Math.min(1, Math.max(0, num(data.bloom, 0))), grain = Math.min(1, Math.max(0, num(data.grain, 0)));
    if (bloom) { x.save(); x.globalCompositeOperation = "screen"; x.globalAlpha = bloom * 0.7; x.filter = `brightness(.62) contrast(3.2) blur(${Math.round(Math.min(w, h) * 0.022)}px)`; x.drawImage(canvas, 0, 0); x.restore(); }
    if (grain) { x.save(); x.globalCompositeOperation = "overlay"; x.globalAlpha = grain * 0.35; const q = noise(), r = random(Math.round(t * 24) + 1), a = Math.floor(r() * 256), b = Math.floor(r() * 256); for (let X = -a; X < w; X += 256) for (let Y = -b; Y < h; Y += 256) x.drawImage(q, X, Y); x.restore(); }
  };
  // Fonts first, or words in the scene would be drawn with the wrong one.
  aim();
  // Kept objects can bring pictures and models of their own, so wait until nothing new appears.
  const settle = async () => { for (let n = 0; n < jobs.length; ) { const l = jobs.slice(n); n = jobs.length; await Promise.all(l); } if (jobs.length) { aim(); redraw(); } if (!list(data.items).length) say("the scene has no items"); if (seconds) for (const s of [0, seconds / 2, seconds]) { place(s); pose(s); world.updateMatrixWorld(true); const b = new T.Box3().setFromObject(world), f = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); if (!b.isEmpty() && !f.intersectsBox(b)) say(`at ${s.toFixed(1)} s nothing is in the picture`); } };
  const ray = new T.Raycaster();
  return { seconds, issues, at: paint, ready: settle().then(() => paint(now, (canvas.ownerDocument as any).__fine)),
    pick: (px, py) => { const t = Number.isFinite(now) ? Math.min(now / 1000, seconds) : seconds; place(t); pose(t); world.updateMatrixWorld(true); ray.setFromCamera(new T.Vector2(px * 2 - 1, 1 - py * 2), cam); let o: T.Object3D | null = ray.intersectObject(world, true)[0]?.object ?? null; while (o && !o.userData.id) o = o.parent; return o?.userData.id ?? null; },
    end: () => { for (const j of junk) j.dispose(); key.shadow.map?.dispose(); top.shadow.map?.dispose(); for (const b of beams) b.s.shadow.map?.dispose(); pile = null; } };
}

/** Draws every scene in a page, and again only what changed since last time. `quality` below 1 is for small previews. */
export function mount(doc: Document, quality = 1): Mounted[] {
  const d = doc as Live, was = d.__scenes ?? [], next: Mounted[] = [];
  for (const canvas of doc.querySelectorAll<HTMLCanvasElement>("canvas[data-scene], canvas[data-ink]")) {
    const ink = canvas.dataset.ink !== undefined, text = doc.getElementById((ink ? canvas.dataset.ink : canvas.dataset.scene) ?? "")?.textContent ?? "", box = canvas.getBoundingClientRect(), w = Math.round(Math.min(2160, canvas.offsetWidth || box.width) * quality), h = Math.round(Math.min(2160, canvas.offsetHeight || box.height) * quality);
    const old = was.find((s) => s.canvas === canvas && s.text === text);
    if (old && canvas.width === w && canvas.height === h) { next.push(old); continue; }
    const data = partial(text);
    if (!data || typeof data !== "object" || !w || !h) { if (text && !data) next.push({ canvas, text, seconds: 0, at: () => {}, pick: () => null, issues: ["the scene is not valid JSON"], ready: Promise.resolve(), end: () => {} }); continue; }
    canvas.width = w; canvas.height = h;
    let m: Mounted | null = null;
    try { m = { canvas, text, ...(ink ? draw(data, canvas) : build(data, canvas, text, () => {})) }; if (!isWhole(text)) m.issues.unshift(ink ? "the drawing is not valid JSON" : "the scene is not valid JSON"); m.at(Infinity); next.push(m); } catch (e: any) { next.push({ canvas, text, seconds: 0, at: () => {}, pick: () => null, issues: [`it cannot be drawn: ${e.message}`], ready: Promise.resolve(), end: () => {} }); }
  }
  for (const s of was) if (!next.includes(s)) s.end();
  return (d.__scenes = next);
}
const isWhole = (t: string) => { try { JSON.parse(t); return true; } catch { return false; } };
/** The same, for the hidden window that makes pictures and videos: resolves when all pictures and models are in. */
export const mountAll = (docs: Document[]) => Promise.all(docs.flatMap((d) => mount(d)).map((s) => s.ready));
