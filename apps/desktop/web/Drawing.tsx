// Things Claude drew in a design that can be saved and used again: an element with data-asset="name" that brings its own styles.
import { useEffect, useRef, useState } from "react";

export const drawingName = (f: string) => f.replace(/\.2d\.html$/i, "").replace(/[-_]+/g, " ");
/** The drawing as it is saved. One that only a 3D scene shows is hidden in its page; alone it is not. */
export function drawing(e: Element) {
  const c = e.cloneNode(true) as HTMLElement;
  if (c.style.display === "none") c.style.removeProperty("display");
  if (!c.getAttribute("style")) c.removeAttribute("style");
  return { name: c.dataset.asset || "drawing", html: c.outerHTML };
}
export const drawings = (d: Document) => { const seen = new Set<string>(); return [...d.querySelectorAll("[data-asset]")].filter((e) => !e.parentElement?.closest("[data-asset]")).map(drawing).filter((x) => !seen.has(x.name) && seen.add(x.name)); };
/** Puts the drawings of its page inside a 3D object, so it keeps its screens and labels elsewhere. */
export function carry<X>(o: X, d: Document): X {
  return JSON.parse(JSON.stringify(o, (k, v) => { const e = k === "picture" && typeof v === "string" && v[0] === "#" ? d.getElementById(v.slice(1)) : null; return e ? drawing(e).html : v; }));
}

/** A small picture of a drawing, from its file or from the design it is in. */
export function Drawing({ src, html }: { src?: string; html?: string }) {
  const ref = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), [bad, setBad] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let on = true;
    (src ? fetch(src).then((r) => { if (!r.ok) throw new Error("missing"); return r.text(); }) : Promise.resolve(html ?? "")).then(async (text) => {
      const f = ref.current, d = f?.contentDocument;
      if (!on || !f || !d) return;
      const e = new DOMParser().parseFromString(text, "text/html").body.firstElementChild;
      if (!e) throw new Error("empty");
      d.body.style.cssText = "margin:0;width:1200px;font:24px Inter,sans-serif;display:grid;place-items:start;background:transparent";
      d.body.replaceChildren(d.importNode(e, true));
      const fit = () => { const r = d.body.firstElementChild?.getBoundingClientRect(), box = f.parentElement!; if (!r?.width || !r.height) return setBad(true); f.style.width = `${Math.max(1200, Math.ceil(r.right))}px`; f.style.height = `${Math.max(1200, Math.ceil(r.bottom))}px`; const k = Math.min(box.clientWidth / r.width, box.clientHeight / r.height); setBad(false); f.style.transform = `translate(${(box.clientWidth - r.width * k) / 2 - r.left * k}px, ${(box.clientHeight - r.height * k) / 2 - r.top * k}px) scale(${k})`; };
      for (const a of d.getAnimations()) try { a.finish(); } catch { a.cancel(); }
      fit(); await d.fonts.ready; if (on) fit();
    }).catch(() => on && setBad(true));
    return () => { on = false; };
  }, [ready, src, html]);
  return <div className={`o2d ${bad ? "bad" : ""}`}><iframe ref={ref} src="/design/blank" sandbox="allow-same-origin" title="" tabIndex={-1} aria-hidden onLoad={() => setReady(true)} /></div>;
}
