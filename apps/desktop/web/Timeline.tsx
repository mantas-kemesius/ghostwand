import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";

import { sceneAt, type Scene } from "../shared/timeline.ts";

/** Where the open video stands, in seconds. Infinity: at rest on its last picture. Not React state: it changes with every frame, and only what shows it should follow. */
export type Clock = { readonly t: number; set: (t: number) => void; on: (f: () => void) => () => void };
export function newClock(): Clock {
  let t = Infinity; const all = new Set<() => void>();
  return { get t() { return t; }, set(x) { if (x === t) return; t = x; for (const f of [...all]) f(); }, on(f) { all.add(f); return () => { all.delete(f); }; } };
}
export const Time = ({ clock, seconds }: { clock: Clock; seconds: number }) => <span className="clock">{useSyncExternalStore(clock.on, () => Math.min(clock.t, seconds).toFixed(1))} <i>/ {seconds.toFixed(1)} s</i></span>;
const Head = ({ clock, total }: { clock: Clock; total: number }) => <i className="head" style={{ left: `${useSyncExternalStore(clock.on, () => Math.min(1, clock.t / total)) * 100}%` }} />;

export const span = (s: Scene) => `${s.t.toFixed(1)}–${s.end.toFixed(1)} s`;

/** How loud the sound is along the way, 0 to 1. `take` changes when the sound does. */
function useWave(src: string | null, take: string) {
  const [wave, set] = useState<number[]>([]);
  useEffect(() => {
    let on = true;
    if (!src) { set([]); return; }
    fetch(src).then((r) => (r.status === 200 ? r.arrayBuffer() : null)).then(async (b) => {
      if (!b) return on && set([]);
      const d = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(b)).getChannelData(0), n = 400, step = d.length / n;
      const l = Array.from({ length: n }, (_, i) => { let s = 0, k = 0; for (let j = Math.floor(i * step); j < (i + 1) * step && j < d.length; j += 4, k++) s += d[j] * d[j]; return Math.sqrt(s / (k || 1)); }), top = Math.max(...l, 0.001);
      if (on) set(l.map((v) => (v / top) ** 0.7));
    }).catch(() => on && set([]));
    return () => { on = false; };
  }, [src, take]);
  return wave;
}

/** A video over time: seconds, pictures, names and sound, all to the same scale. `at`: the moments Claude has in hand right now. `fresh`: where a change has just come in. */
export function Timeline({ scenes, clock, at, fresh, doing, sel, pick, scrub, still, tile, sound, take, muted, waiting }: { scenes: Scene[]; clock: Clock; at: number[]; fresh: number | "all" | null; doing: string; sel: string; pick: (i: number, t: number) => void; scrub: (t: number) => void; still: (s: Scene) => number; tile: (t: number, w: number, h: number) => ReactNode; sound: string | null; take: string; muted: boolean; waiting: boolean }) {
  const now = useSyncExternalStore(clock.on, () => sceneAt(scenes, clock.t)), busy = new Set(at.map((t) => sceneAt(scenes, t))), down = useRef(false);
  const lanes = useRef<HTMLDivElement>(null), [W, setW] = useState(0), wave = useWave(sound, take), total = scenes.at(-1)!.end;
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); o.observe(lanes.current!); return () => o.disconnect(); }, []);
  const timeAt = (x: number) => { const r = lanes.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.x) / r.width)) * total; };
  const move = (e: PointerEvent) => scrub(timeAt(e.clientX));
  const every = [1, 2, 5, 10].find((n) => (W / total) * n >= 46) ?? 15, marks = Array.from({ length: Math.floor(total / every) + 1 }, (_, i) => i * every), pct = (t: number) => `${(t / total) * 100}%`;
  // Pictures are about as wide as they are high; a wide window gets wider ones, not more.
  const wide = Math.max(56, W / 14), bars = Math.max(1, Math.floor(W / 5));
  const box = (s: Scene) => ({ left: pct(s.t), width: `calc(${pct(s.end - s.t)} - 3px)` }), cls = (i: number) => `${i === now ? "now" : ""} ${sel === span(scenes[i]) ? "sel" : ""} ${busy.has(i) ? "busy" : ""} ${fresh === "all" || (fresh !== null && sceneAt(scenes, fresh) === i) ? "fresh" : ""}`;
  const block = (s: Scene, i: number, inside: ReactNode, main: boolean) => <button key={i} style={box(s)} className={cls(i)} tabIndex={main ? undefined : -1} aria-current={i === now} aria-label={`Scene ${i + 1}${s.name ? `, ${s.name}` : ""}, ${span(s)}`} title={`${s.name || `Scene ${i + 1}`}  ${span(s)}${busy.has(i) ? `\n${doing}` : ""}`}
    onClick={(e) => pick(i, e.detail ? Math.min(s.end - 0.01, Math.max(s.t, timeAt(e.clientX))) : still(s))}>{inside}</button>;
  return (
    <div className="tl">
      <div className="lanes1" ref={lanes}>
        <div className="rule1" title="Drag to move through the video" onPointerDown={(e) => { down.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => { if (down.current) move(e); }} onPointerUp={() => { down.current = false; }} onPointerCancel={() => { down.current = false; }}>
          {marks.map((t) => <span key={t} style={{ left: pct(t) }}>{t}s</span>)}
          {marks.flatMap((t) => [2, 3, 4].map((k) => t + (every * k) / 6)).filter((t) => t < total).map((t) => <i key={t} style={{ left: pct(t) }} />)}
        </div>
        <div className="film1">{W > 0 && scenes.map((s, i) => {
          const w = ((s.end - s.t) / total) * W - 3, n = Math.max(1, Math.round(w / wide));
          return block(s, i, Array.from({ length: n }, (_, k) => <span key={k}>{tile(n === 1 ? still(s) : s.t + ((k + 0.6) / n) * (s.end - s.t), Math.ceil(w / n), 52)}</span>), true);
        })}</div>
        <div className="names1">{scenes.map((s, i) => block(s, i, s.name || `Scene ${i + 1}`, false))}</div>
        {sound && <div className={`wave1 ${muted ? "off" : ""}`}>{wave.length > 0 && <svg viewBox={`0 0 ${bars} 2`} preserveAspectRatio="none" aria-hidden><path vectorEffect="non-scaling-stroke" d={Array.from({ length: bars }, (_, i) => { const v = Math.max(0.05, Math.max(...wave.slice(Math.floor((i / bars) * wave.length), Math.floor(((i + 1) / bars) * wave.length) + 1)) * 0.78); return `M${i + 0.5} ${(1 - v).toFixed(3)}V${(1 + v).toFixed(3)}`; }).join("")} /></svg>}</div>}
        {!sound && waiting && <i className="bone sound" />}
        <Head clock={clock} total={total} />
      </div>
    </div>
  );
}
