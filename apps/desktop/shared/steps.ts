// What Claude is doing, in words for people. The chat, the list of projects and the preview all say the same thing.

/** Steps that were put together as one line. */
export type Gathered = Step & { pics: string[]; say: string[]; designs?: number[]; of?: Map<number, string[]> };

export type Step = { id: string; label: string; state: "on" | "ok" | "failed"; note?: boolean; kind?: string; pic?: string; pics?: string[]; say?: string[]; live?: string; thought?: string; quote?: string; design?: number; did?: string[]; fresh?: boolean; moments?: number[]; edit?: boolean };

/** The one line for "right now". */
export function doing(item: { state: string; text?: string; steps?: Step[] } | null | undefined) {
  if (!item || item.state !== "working") return "";
  const on = item.steps?.findLast((s) => s.state === "on");
  return on ? on.label : item.steps?.length || item.text ? "Thinking" : "Starting Claude";
}

const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, 3).slice(0, -1).join(", ")} and ${l.length > 3 ? "more" : l.at(-1)}`);
export const sentence = (n: number, parts: string[], fresh?: boolean) => (fresh ? `Design ${n} added` : `Design ${n}: ${parts.length ? `new ${and(parts)}` : "small adjustments"}`);
/** Labels saved by earlier versions of the app said nothing about what changed. */
export const tidy = (label: string) => label.replace(/^(Design \d+): design$/, "$1: small adjustments").replace(/^(Design \d+): new$/, "$1 added").replace(/^(Design \d+): new text(, design)?$/, (_, d, more) => `${d}: new words${more ? " and look" : ""}`);

/** Steps that belong together are one line: several looks at the same thing with all their pictures, several changes to one design. */
export function gather(steps: Step[]): Gathered[] {
  const out: Gathered[] = [], own = (x: Gathered) => (x.kind === "proof" ? { ...x, designs: [x.design!], of: new Map([[x.design!, x.say]]), label: x.state === "on" ? x.label : `Checked design ${x.design}` } : x);
  for (const s of steps) {
    const l = out.at(-1), pics = s.pics ?? (s.pic ? [s.pic] : []), name = s.say ?? [], x = { ...s, label: s.note ? s.label : tidy(s.label), pics: [...pics], say: [...name] };
    if (!l || l.note || s.note || l.kind === "thought" || s.kind === "thought") out.push(own(x));
    else if (l.design && l.design === s.design && l.did && s.did) { l.did = [...new Set([...l.did, ...s.did])]; l.fresh ||= s.fresh; l.state = s.state; l.live = s.live; l.label = sentence(s.design, l.did, l.fresh); }
    else if (s.kind === "proof" && l.kind === "proof") {
      l.designs = [...new Set([...l.designs!, s.design!])].sort((a, b) => a - b);
      l.state = s.state; l.pics.push(...pics); l.of!.set(s.design!, name.length ? name : l.of!.get(s.design!) ?? []);
      l.say = l.designs.length > 1 ? l.designs.flatMap((n) => (l.of!.get(n) ?? []).map((t) => `Design ${n}: ${t}`)) : [...l.of!.values()][0];
      l.label = s.state === "on" ? s.label : `Checked design ${and(l.designs.map(String))}`;
    } else if (s.kind && s.kind === l.kind && s.kind !== "proof") { l.pics.push(...pics); l.state = s.state; if (s.kind === "kit") l.label = `Looking at ${l.pics.length} of your pictures`; }
    else if (l.label === x.label && l.state !== "on") { l.state = s.state; l.pics.push(...pics); l.say = name.length ? [...name] : l.say; l.live = s.live; }
    else out.push(own(x));
  }
  return out;
}
