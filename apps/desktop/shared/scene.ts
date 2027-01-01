// What a 3D scene may contain, without drawing it: the ready-made objects, and reading a scene that is still being written.
// A scene is data inside a design's page: <canvas data-scene="id"></canvas> and <script type="application/json" id="id">{…}</script>.

/** The longest start of a JSON text that is complete, so a scene can be shown while Claude writes it. */
export function partial(text: string): any {
  try { return JSON.parse(text); } catch { /* still being written */ }
  const open: string[] = []; let inside = false, best = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inside) { if (c === "\\") i++; else if (c === '"') inside = false; continue; }
    if (c === '"') inside = true;
    else if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") { open.pop(); best = text.slice(0, i + 1) + [...open].reverse().join(""); }
  }
  try { return best && JSON.parse(best); } catch { return null; }
}

/** Ready-made things most product videos need. "screen" on a part is where the picture of whoever uses it goes. */
export const READY: Record<string, any> = {
  phone: { parts: [
    { shape: "box", size: [1, 2.06, 0.1], round: 0.16, corner: "z", color: "#1b1c20", finish: "metal" },
    { shape: "plane", size: [0.94, 2], round: 0.13, at: [0, 0, 0.0515], color: "#0b0b0d", finish: "screen", screen: true },
    { shape: "box", size: [0.26, 0.06, 0.004], round: 0.03, corner: "z", at: [0, 0.9, 0.053], color: "#000000" },
    { shape: "box", size: [0.02, 0.22, 0.04], round: 0.01, at: [0.505, 0.35, 0], color: "#2b2c31", finish: "metal" },
    { shape: "box", size: [0.4, 0.4, 0.03], round: 0.1, corner: "z", at: [-0.24, 0.76, -0.06], color: "#26272c", finish: "gloss" },
    { shape: "cylinder", r: 0.08, h: 0.04, at: [-0.33, 0.85, -0.08], turn: [90, 0, 0], color: "#08080a", finish: "gloss" },
    { shape: "cylinder", r: 0.08, h: 0.04, at: [-0.15, 0.67, -0.08], turn: [90, 0, 0], color: "#08080a", finish: "gloss" },
  ] },
  laptop: { parts: [
    { shape: "box", size: [3, 0.09, 2], round: 0.04, at: [0, 0.045, 0], color: "#c9ccd1", finish: "metal" },
    { shape: "plane", size: [2.7, 0.95], round: 0.04, at: [0, 0.0915, -0.3], turn: [-90, 0, 0], color: "#1c1d20", finish: "matte" },
    { shape: "plane", size: [1, 0.62], round: 0.04, at: [0, 0.0915, 0.57], turn: [-90, 0, 0], color: "#b9bcc2", finish: "satin" },
    { at: [0, 0.09, -0.98], turn: [-14, 0, 0], parts: [
      { shape: "box", size: [3, 1.94, 0.05], round: 0.05, corner: "z", at: [0, 0.97, 0], color: "#c9ccd1", finish: "metal" },
      { shape: "plane", size: [2.88, 1.8], round: 0.03, at: [0, 0.98, 0.0262], color: "#0b0b0d", finish: "screen", screen: true },
    ] },
  ] },
  window: { parts: [
    { shape: "box", size: [3.2, 2.2, 0.06], round: 0.1, corner: "z", color: "#f2f3f5", finish: "satin" },
    { shape: "plane", size: [3.1, 1.86], round: 0.04, at: [0, -0.11, 0.0315], color: "#ffffff", finish: "screen", screen: true },
    ...["#ff5f57", "#febc2e", "#28c840"].map((color, i) => ({ shape: "plane", size: [0.1, 0.1], round: 0.05, at: [-1.45 + i * 0.16, 0.96, 0.032], color })),
  ] },
  package: { parts: [
    { shape: "box", size: [1.6, 1.1, 1.2], round: 0.015, at: [0, 0.55, 0], color: "#c69a6b", finish: "paper" },
    { shape: "box", size: [1.604, 0.004, 0.2], at: [0, 1.101, 0], color: "#e6d3b3", finish: "satin" },
    { shape: "box", size: [0.004, 0.3, 0.2], at: [0.801, 0.95, 0], color: "#e6d3b3", finish: "satin" },
    { shape: "plane", size: [0.7, 0.45], round: 0.02, at: [0, 0.55, 0.6015], color: "#ffffff", finish: "paper", screen: true },
  ] },
};

/** The scenes written in a page. */
export const scenes = (html: unknown) => [...String(html).matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => partial(m[1])).filter((s) => s && typeof s === "object" && Array.isArray(s.items));
/** An object with everything it is made of inside it, so it works in another scene. */
export function standalone(objects: Record<string, any>, name: string): { parts: any[] } {
  const fill = (n: any, seen: string[]) => {
    if (!n || typeof n !== "object") return n;
    const { use, ...rest } = n, parts = Array.isArray(n.parts) ? n.parts.map((p: any) => fill(p, seen)) : undefined, own = typeof use === "string" && objects[use] && !seen.includes(use);
    if (!own) return parts ? { ...n, parts } : n;
    return { ...rest, parts: [...(objects[use].parts ?? []).map((p: any) => fill(p, [...seen, use])), ...(parts ?? [])] };
  };
  return { parts: (objects[name]?.parts ?? []).map((p: any) => fill(p, [name])) };
}
