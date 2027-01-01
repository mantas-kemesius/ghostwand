import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export type Command = { name: string; hint?: string; run: () => void };
/** ⌘K: every project and action by name. */
export function Palette({ commands }: { commands: Command[] }) {
  const box = useRef<HTMLDialogElement>(null), [q, setQ] = useState(""), [at, setAt] = useState(0);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); const b = box.current!; if (b.open) b.close(); else { setQ(""); setAt(0); b.showModal(); } } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const found = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return commands.filter((c) => w.every((x) => `${c.name} ${c.hint ?? ""}`.toLowerCase().includes(x))).slice(0, 9); }, [q, commands]);
  const go = (c?: Command) => { if (!c) return; box.current!.close(); c.run(); };
  return (
    <dialog ref={box} className="palette" aria-label="Commands" onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div><Search /><input autoFocus aria-label="Search" placeholder="Go to a project or do something" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % Math.max(1, found.length)); } if (e.key === "Enter") { e.preventDefault(); go(found[at]); } }} /></div>
      <ul>{found.map((c, i) => <li key={c.name + i}><button className={i === at ? "on" : ""} onPointerMove={() => setAt(i)} onClick={() => go(c)}><span>{c.name}</span><small>{c.hint}</small></button></li>)}{!found.length && <li><p>Nothing found</p></li>}</ul>
    </dialog>
  );
}
