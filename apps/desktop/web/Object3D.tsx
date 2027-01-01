// A small picture of a 3D object: one that was uploaded, or one kept from an earlier design.
import { useEffect, useRef, useState } from "react";

import { mount } from "./scene";

export const objectName = (f: string) => f.replace(/\.(glb|3d\.json)$/i, "").replace(/[-_]+/g, " ");
export function Object3D({ src, parts }: { src?: string; parts?: unknown }) {
  const ref = useRef<HTMLDivElement>(null), [bad, setBad] = useState(false), what = JSON.stringify(src ? { use: src } : { parts });
  useEffect(() => {
    const box = ref.current!, doc = document.implementation.createHTMLDocument(), c = doc.createElement("canvas"), s = doc.createElement("script");
    c.dataset.scene = "o"; s.type = "application/json"; s.id = "o"; s.textContent = `{"camera":[{"around":32,"up":18}],"items":[${what}]}`; doc.body.append(c, s);
    // Laid out nowhere, so it says its own size.
    Object.defineProperties(c, { offsetWidth: { value: 128 }, offsetHeight: { value: 128 } });
    const [m] = mount(doc);
    box.replaceChildren(m.canvas); m.ready.then(() => setBad(m.issues.length > 0), () => setBad(true));
    return () => m.end();
  }, [what]);
  return <div className={`o3d ${bad ? "bad" : ""}`} ref={ref} />;
}
