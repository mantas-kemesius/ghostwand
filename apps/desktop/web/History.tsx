import { Clock, Redo2, Eye, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { tidy } from "../shared/steps.ts";
import type { Draft } from "./api";
import { keys } from "./os";

/** An empty chat box gives way to these single keys, so having it focused never locks them. */
export const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement;
  if (t.closest?.("[data-dd]")) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !(t.tagName === "TEXTAREA" && !(t as HTMLTextAreaElement).value && [" ", "ArrowLeft", "ArrowRight"].includes(e.key));
};
/** The version a version was made from. After an undo and a new change that is not simply the one before it in the list. */
export const parent = (d: Draft, n?: number | null) => { const k = d.versions.findIndex((v) => v.n === n), v = d.versions[k]; return v?.from === undefined ? d.versions[k - 1] : d.versions.find((x) => x.n === v.from); };
export const near = (d: Draft) => ({ prev: parent(d, d.current), next: d.versions.findLast((v) => parent(d, v.n)?.n === d.current) });

export function Pop({ open, set, label, children, cls = "", title }: { open: boolean; set: (on: boolean) => void; label: ReactNode; children: ReactNode; cls?: string; title?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // A dropdown inside opens on top of the page, not in here: using or closing it leaves this open.
    const inner = (e: Event) => !!(e.target as HTMLElement).closest?.("[data-dd=list]");
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !inner(e)) set(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape" && !inner(e)) set(false); };
    addEventListener("mousedown", down); addEventListener("keydown", key);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key); };
  }, [open]);
  return <div className="menu" ref={ref}><button type="button" className={cls} title={title} aria-label={title} aria-expanded={open} onClick={() => set(!open)}>{label}</button>{open && <div className="pop">{children}</div>}</div>;
}

/** Arrow keys move between the choices of a group, as they do in every Mac app, and go no further. */
export const arrows = (e: React.KeyboardEvent<HTMLElement>) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!d) return;
  const l = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")], to = l[(l.indexOf(document.activeElement as HTMLElement) + d + l.length) % l.length];
  e.preventDefault(); e.stopPropagation(); to?.focus(); to?.click();
};

/** Undo, redo and every version. Holding C shows a reel as it was before. The same for reels and ads. */
export function History({ draft, restore, can, compare }: { draft: Draft; restore: (n: number) => void; can?: boolean; compare?: (on: boolean) => void }) {
  const { prev, next } = near(draft), [open, set] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // An empty chat box has nothing of its own to undo.
      const t = e.target as HTMLTextAreaElement, blank = t.tagName === "TEXTAREA" && !t.value && !!t.closest(".compose");
      if (typing(e) && !blank) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); const v = e.shiftKey ? next : prev; if (v && !draft.working) restore(v.n); return; }
      if (typing(e)) return;
      if (e.key === "c" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && can) compare?.(true);
    };
    const up = (e: KeyboardEvent) => { if (e.key === "c") compare?.(false); }, off = () => compare?.(false);
    addEventListener("keydown", down); addEventListener("keyup", up); addEventListener("blur", off);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("blur", off); };
  }, [draft.working, prev, next, restore, can, compare]);
  return (
    <>
      <div className="undo">
        <button aria-label="Undo" title={draft.working ? "You can undo when Claude is done" : `Undo  ${keys("Z")}`} disabled={!prev || draft.working} onClick={() => prev && restore(prev.n)}><Undo2 /></button>
        <button aria-label="Redo" title={draft.working ? "You can redo when Claude is done" : `Redo  ${keys("Z", true)}`} disabled={!next || draft.working} onClick={() => next && restore(next.n)}><Redo2 /></button>
        {compare && <button aria-label="Hold to see it before the last change" title={can ? "Hold to see it before the last change  C" : "Nothing to compare with yet"} disabled={!can} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); compare(true); }} onPointerUp={() => compare(false)} onPointerCancel={() => compare(false)}><Eye /></button>}
      </div>
      <Pop open={open} set={set} title="Earlier versions" label={<Clock />}>
        {draft.working && <p className="why">Claude is working. You can go back to one of these when it is done.</p>}<ol className="vers">
          {[...draft.versions].reverse().map((v) => (
            <li key={v.n}><button className={v.n === draft.current ? "on" : ""} disabled={draft.working} onClick={() => { restore(v.n); set(false); }}>
              <b>{v.n}</b><span>{tidy(v.label)}</span><small>{v.by === "claude" ? "Claude" : "You"} · {new Date(v.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small>
            </button></li>
          ))}
        </ol>
      </Pop>
    </>
  );
}
