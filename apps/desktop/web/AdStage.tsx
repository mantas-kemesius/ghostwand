import { Check, Columns2, Pause, Play, Plus, ThumbsDown, ThumbsUp, Trash2, SkipBack, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";

import type { Change } from "../shared/change.ts";
import { length, seek } from "../shared/page.ts";
import { scenes as modelled, standalone } from "../shared/scene.ts";
import { SIZES } from "../shared/sizes.ts";
import type { Size } from "../shared/types.ts";
import { sceneAt, scenes as scenesOf, type Scene } from "../shared/timeline.ts";
import { api, type At, type Draft, type El, type FullImage, type Job } from "./api";
import { carry, drawing } from "./Drawing";
import { History, Pop, arrows, typing } from "./History";
import { changeShows } from "./changed";
import { LoadingArt, LoadingTimeline } from "./Loading";
import { mount } from "./scene";
import { newClock, span, Time, Timeline, type Clock } from "./Timeline";
import { doing as steps } from "../shared/steps.ts";
import { FOLDER } from "./os";

export type Sketch = { option: string; html: string } | null;
type Props = {
  full: FullImage; live: { changes: Change[]; mine?: boolean; tick: number }; sketch: Sketch; el: El | null; setEl: (e: El | null) => void;
  send: (t: string, at: At) => Promise<unknown> | undefined; job: (Job & { id: string }) | null; fail: (e: unknown) => void;
};
type Dim = { w: number; h: number };
/** A page that is still only styles would show as a blank sheet. */
const drawn = (html: string) => /<body\b[^>]*>[\s\S]*(>[^<>]*[^\s<>][^<>]*|<(svg|img|canvas)\b)/i.test(html.replace(/<(style|script)\b[\s\S]*?(<\/\1>|$)/gi, ""));
const moves = (html = "") => /@keyframes\s|"seconds"\s*:\s*(0?\.)?[1-9]/.test(html);
type Box = Dim & { x: number; y: number };

/** The page without anything that could act: a design is a picture. Its own policy (no scripts at all) stops the rest. */
const parse = (html: string) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  for (const e of d.querySelectorAll('script:not([type="application/json"]), meta[http-equiv], base, iframe, frame, object, embed')) e.remove();
  for (const e of d.querySelectorAll("*")) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name);
  return d;
};
const find = (d: Document, path: number[]) => path.reduce<Element | null>((e, i) => e?.children[i] ?? null, d.body);
const pathOf = (e: Element) => { const p: number[] = []; for (let x = e; x.parentElement && x !== x.ownerDocument.body; x = x.parentElement) p.unshift([...x.parentElement.children].indexOf(x)); return p; };
const words = (e: Element) => [...pieces(e)].map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
const NAMES: Record<string, string> = { H1: "Headline", H2: "Heading", H3: "Heading", P: "Text", SPAN: "Text", B: "Text", STRONG: "Text", IMG: "Picture", CANVAS: "3D scene", A: "Button", BUTTON: "Button", SMALL: "Small print" };
const describe = (e: Element, option: string): El => ({ option, path: pathOf(e), label: e.classList.contains("cta") ? "Button" : (NAMES[e.tagName] ?? (e.children.length ? "Area" : "Shape")), text: words(e).slice(0, 200), html: e.outerHTML.slice(0, 600) });
/** The words of something, piece by piece as they are styled. */
function pieces(e: Element) { const w = e.ownerDocument.createTreeWalker(e, NodeFilter.SHOW_TEXT), out: Text[] = []; while (w.nextNode()) if (w.currentNode.textContent?.trim() && !(w.currentNode.parentElement?.closest("style, script"))) out.push(w.currentNode as Text); return out; }

/** When the style sheets of a page are in. Until then what moves by an easing from fonts.css does not exist, and afterwards it would start by itself. */
const styled = (d: Document) => Promise.all([...d.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((l) => !l.sheet).map((l) => new Promise<void>((go) => { l.addEventListener("load", () => go()); l.addEventListener("error", () => go()); setTimeout(go, 4000); })));

/** A design at its real size, scaled down. It rests on its last frame, on the moment `at`, or where the clock stands; `playing` runs it from there. Only what changed is replaced, so nothing flashes while Claude works. */
function Frame({ html, size, width, at = Infinity, clock, playing = false, ended, sound, onDoc }: { html: string; size: Size; width: number; at?: number; clock?: Clock; playing?: boolean; ended?: () => void; sound?: (seconds: number) => string | null; onDoc?: (d: Document) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), busy = useRef(false);
  const { w, h } = SIZES[size], k = width / w;
  const now = () => (clock ? clock.t : at) * 1000;
  useEffect(() => {
    const d = ref.current?.contentDocument;
    if (!ready || !d?.body) return;
    const next = parse(html);
    const put = (from: Element, to: Element) => { for (const a of [...to.attributes]) if (!from.hasAttribute(a.name)) to.removeAttribute(a.name); for (const a of from.attributes) if (to.getAttribute(a.name) !== a.value) try { to.setAttribute(a.name, a.value); } catch { /* half-written */ } };
    put(next.documentElement, d.documentElement);
    put(next.body, d.body);
    const was = [...d.head.children], now1 = [...next.head.children];
    now1.forEach((n, i) => { const o = was[i]; if (!o) d.head.append(d.importNode(n, true)); else if (o.tagName === "STYLE" && n.tagName === "STYLE") { if (o.textContent !== n.textContent) o.textContent = n.textContent; } else if (o.outerHTML !== n.outerHTML) o.replaceWith(d.importNode(n, true)); });
    was.slice(now1.length).forEach((o) => o.remove());
    if (d.body.innerHTML !== next.body.innerHTML) d.body.replaceChildren(...[...next.body.childNodes].map((n) => d.importNode(n, true)));
    // At rest it is drawn as finely as a picture; playing takes one view per frame.
    (d as any).__fine = k > 0.12 ? 8 : 2;
    const sharp = Math.min(1, k * devicePixelRatio);
    for (const s of mount(d, sharp)) s.ready.then(() => { if (!busy.current) s.at(now(), (d as any).__fine); }, () => {});
    if (!busy.current) seek(d, now());
    onDoc?.(d);
    if ([...d.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].every((l) => l.sheet)) return;
    let on = true;
    styled(d).then(() => { if (!on) return; if (!busy.current) seek(d, now()); onDoc?.(d); });
    return () => { on = false; };
  }, [html, ready, Math.round(k * 20)]);
  useEffect(() => { const d = ref.current?.contentDocument; if (ready && d && !clock) seek(d, at * 1000); }, [at]);
  // Moved by hand: quick pictures on the way, a fine one where it stops.
  useEffect(() => {
    if (!clock || playing) return;
    let frame = 0, rest = 0;
    const show = (views: number) => { const d = ref.current?.contentDocument as any; if (!d?.body) return; const fine = d.__fine; d.__fine = views; seek(d, now()); d.__fine = fine; };
    const off = clock.on(() => { cancelAnimationFrame(frame); clearTimeout(rest); frame = requestAnimationFrame(() => show(1)); rest = window.setTimeout(() => show(k > 0.12 ? 8 : 2), 140); });
    return () => { off(); cancelAnimationFrame(frame); clearTimeout(rest); };
  }, [clock, playing, k]);
  useEffect(() => {
    const d = ref.current?.contentDocument;
    if (!ready || !playing || !clock || !d) return;
    let on = true, frame = 0, heard: HTMLAudioElement | null = null, file = "";
    const drawn = () => (d as any).__scenes ?? [];
    busy.current = true;
    styled(d).then(() => Promise.all([d.fonts.ready, ...drawn().map((s: any) => s.ready)])).catch(() => {}).then(async () => {
      const end = length(d), from = clock.t * 1000 >= end - 30 ? 0 : clock.t * 1000, src = sound?.(end / 1000);
      // The sound is whole and ready before the picture starts, so both begin together, from any moment.
      if (src) await Promise.race([new Promise((go) => setTimeout(go, 4000)), fetch(src).then((r) => (r.status === 200 ? r.blob() : null)).then((b) => b && new Promise<void>((go) => { if (!on) return go(); const a = new Audio(file = URL.createObjectURL(b)); a.onloadeddata = () => { a.currentTime = from / 1000; heard = a; go(); }; a.onerror = () => go(); }))]).catch(() => {});
      if (!on) return;
      if (!end) return ended?.();
      clock.set(from / 1000);
      seek(d, from);
      heard?.play().catch(() => {});
      for (const a of d.getAnimations()) if (from < Number(a.effect!.getComputedTiming().endTime)) a.play(); // one that is over would start again
      // The same clock for the 3D scenes, the words over them and the timeline.
      const start = performance.now() - from;
      const next = () => { if (!on) return; const t = performance.now() - start; if (t >= end) { clock.set(Infinity); return ended?.(); } for (const s of drawn()) s.at(t); clock.set(t / 1000); frame = requestAnimationFrame(next); };
      next();
    });
    return () => { on = false; busy.current = false; cancelAnimationFrame(frame); heard?.pause(); if (file) URL.revokeObjectURL(file); const x = ref.current?.contentDocument; if (x?.body) seek(x, clock.t * 1000); };
  }, [playing, ready]);
  // A canvas shows nothing in a frame that may not run scripts, so it may; the policy of /design/blank still lets none run.
  return <iframe ref={ref} src="/design/blank" sandbox="allow-same-origin allow-scripts" title="Ad" tabIndex={-1} onLoad={() => setReady(true)} style={{ width: w, height: h, transform: `scale(${k})` }} />;
}

/** The open design: hover to see what a click selects. */
function Artboard({ page, sound, html, size, option, box, el, setEl, off, busy, lit, clock, playing, ended, measured }: { page: { current: Document | null }; sound?: (seconds: number) => string | null; busy: boolean; clock: Clock; playing: boolean; ended: () => void; measured: (seconds: number) => void; html: string; size: Size; option: string; box: Dim; el: El | null; setEl: (e: El | null) => void; off: boolean; lit: boolean }) {
  const doc = useRef<Document | null>(null), [hover, setHover] = useState<Box | null>(null), [sel, setSel] = useState<Box | null>(null), [tick, setTick] = useState(0);
  const k = box.w / SIZES[size].w;
  /** Where an element shows, without the parts its parents crop away. */
  const place = (e: Element | null): Box | null => {
    if (!e) return null;
    const r = e.getBoundingClientRect();
    let { left, top, right, bottom } = r;
    for (let p = e.parentElement; p; p = p.parentElement) {
      if (p !== p.ownerDocument.body && p !== p.ownerDocument.documentElement && p.ownerDocument.defaultView!.getComputedStyle(p).overflowX === "visible") continue;
      const c = p.getBoundingClientRect();
      left = Math.max(left, c.left); top = Math.max(top, c.top); right = Math.min(right, c.right); bottom = Math.min(bottom, c.bottom);
    }
    return right > left && bottom > top ? { x: left * k, y: top * k, w: (right - left) * k, h: (bottom - top) * k } : null;
  };
  const under = (e: PointerEvent | React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(), x = doc.current?.elementFromPoint((e.clientX - r.x) / k, (e.clientY - r.y) / k); return x && x !== doc.current!.body && x !== doc.current!.documentElement ? x : null; };
  useEffect(() => setHover(null), [k, el, off]);
  // Things move with the clock, and their outlines with them.
  useEffect(() => { let t = 0; const off = clock.on(() => { clearTimeout(t); t = window.setTimeout(() => setTick((n) => n + 1), 160); }); return () => { off(); clearTimeout(t); }; }, [clock]);
  useEffect(() => { setSel(el?.path && !/^(3D object|Drawing)$/.test(el.label) && el.option === option && doc.current ? place(find(doc.current, el.path)) : null); }, [el, option, k, tick]);
  const mark = (b: Box | null, cls: string) => b && <i className={cls} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />;
  return (
    <div className="board">
      <div className={`art ${lit ? "lit" : ""} ${busy ? "busy" : ""}`} style={{ width: box.w, height: box.h }}>
        <Frame html={html} size={size} width={box.w} clock={clock} playing={playing} ended={ended} sound={sound} onDoc={(d) => { doc.current = page.current = d; measured(length(d) / 1000); setTick((t) => t + 1); setTimeout(() => setTick((t) => t + 1), 250); }} />
        {off && <div className="hit" style={{ cursor: "default" }} />}
        {!off && <div className="hit" onPointerMove={(e) => setHover(place(under(e)))} onPointerLeave={() => setHover(null)} onClick={(e) => {
          const x = under(e);
          if (!x) return setEl(null);
          const it = describe(x, option), s = (doc.current as any)?.__scenes?.find((m: any) => m.canvas === x), r = x.getBoundingClientRect(), b = e.currentTarget.getBoundingClientRect();
          const id = s?.pick(((e.clientX - b.x) / k - r.x) / r.width, ((e.clientY - b.y) / k - r.y) / r.height);
          const ink = (x as HTMLElement).dataset.ink; setEl(id ? { ...it, label: ink ? "Drawing" : "3D object", text: id, html: ink ? `the item with "id":"${id}" in the drawing "${ink}"` : `the object with "id":"${id}" in the 3D scene "${(x as HTMLElement).dataset.scene}"` } : it);
        }} />}
        {!off && mark(hover, "hov")}{mark(sel, "sel")}
      </div>
    </div>
  );
}

function Space({ children }: { children: (w: number, h: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [s, set] = useState([0, 0]);
  useEffect(() => { const o = new ResizeObserver(([e]) => set([Math.floor(e.contentRect.width), Math.floor(e.contentRect.height)])); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <div className="space" ref={ref}>{s[1] > 60 && children(s[0], s[1])}</div>;
}

/** All variations next to each other, as large as fits. Click one to open it. */
function Compare({ options, size, W, H, marks, busy, open, like, drop }: { options: { name: string; html: string }[]; size: Size; W: number; H: number; marks: Draft["marks"]; busy: boolean; open: (name: string) => void; like: (name: string, on: boolean) => void; drop: (name: string) => void }) {
  const { w, h } = SIZES[size], n = options.length, gap = 16, low = 34;
  const fit = (across: number) => Math.min((W - 6 - gap * (across - 1)) / across / w, ((H - 6 - gap * (Math.ceil(n / across) - 1)) / Math.ceil(n / across) - low) / h);
  const across = Array.from({ length: n }, (_, i) => i + 1).reduce((a, b) => (fit(b) > fit(a) ? b : a), 1), k = Math.max(0.05, fit(across));
  return (
    <div className="compare" style={{ gridTemplateColumns: `repeat(${across}, ${w * k}px)`, gap }}>
      {options.map((o, i) => <figure key={o.name}>
        <button aria-label={`Open design ${i + 1}`} onClick={() => open(o.name)}><div className="art" style={{ width: w * k, height: h * k }}><Frame html={o.html} size={size} width={w * k} /></div></button>
        <figcaption><span>Design {i + 1}</span><span className="grow" />{!busy && <>
          <button aria-label={`Design ${i + 1} is good`} title="Claude aims for more like this" aria-pressed={marks?.[o.name]?.like === true} onClick={() => like(o.name, marks?.[o.name]?.like !== true)}><ThumbsUp /></button>
          {n > 1 && <button aria-label={`Remove design ${i + 1}`} title="Remove. Undo brings it back." onClick={() => drop(o.name)}><Trash2 /></button>}
        </>}</figcaption>
      </figure>)}
    </div>
  );
}

export function AdStage({ full, live, sketch, el, setEl, send, job, fail }: Props) {
  const { draft, file, brand, chat } = full;
  const [cur, setCur] = useState(""), [menu, setMenu] = useState(false), [lit, setLit] = useState(""), [compare, setCompare] = useState(false);
  const [clock] = useState(newClock), [playing, setPlaying] = useState(false), [seconds, setSeconds] = useState(0), [muted, setMuted] = useState(false), [why, setWhy] = useState(false);
  const sizeKey = draft.video ? "size-video" : "size";
  const [size, setSize] = useState<Size>(() => { const kept = localStorage.getItem(sizeKey) ?? ""; return Object.hasOwn(SIZES, kept) ? (kept as Size) : draft.video ? "story" : "portrait"; });
  useEffect(() => localStorage.setItem(sizeKey, size), [size]);
  const touched = useRef(0);
  const restore = useCallback((n: number) => api.post(draft.id, "restore", { n }).catch(fail), [draft.id, fail]);

  // The page Claude is writing right now stands in for the saved one, and joins the list if it is new.
  const options = useMemo(() => {
    if (!sketch || !draft.working || !drawn(sketch.html)) return file.options;
    return file.options.some((o) => o.name === sketch.option) ? file.options.map((o) => (o.name === sketch.option ? { ...o, html: sketch.html } : o)) : [...file.options, { name: sketch.option, html: sketch.html }];
  }, [file, sketch, draft.working]);
  const asked = Number(/^Design (\d)/.exec([...chat].reverse().find((c) => c.role === "you" && c.state === "sent")?.text ?? "")?.[1] ?? 0);
  const doing = draft.working ? steps(chat.findLast((c) => c.role === "claude")) || "Thinking" : "", at = Number(/design (\d+)/i.exec(doing)?.[1] ?? 0); // the design Claude has in hand
  const waiting = draft.working ? Math.max(options.length ? 0 : 1, (file.options.length ? 0 : asked) - options.length, doing.startsWith("Drawing") && at > options.length ? 1 : 0) : 0;
  const open = options.find((o) => o.name === cur) ?? options[0], number = options.findIndex((o) => o === open) + 1;

  // Follow Claude to the design it is working on, unless the user has just picked one.
  const follow = useCallback((name?: string) => { if (name && Date.now() - touched.current > 6000) setCur(name); }, []);
  useEffect(() => follow(sketch?.option), [sketch?.option, follow]);
  useEffect(() => {
    const hit = live.changes.find((c) => c.option)?.option;
    if (!live.tick || !hit) return;
    if (!live.mine) follow(hit);
    setLit(hit);
    const t = setTimeout(() => setLit(""), 1600);
    return () => clearTimeout(t);
  }, [live.tick]);
  // A selection follows its element through edits, or ends with it.
  useEffect(() => {
    if (!el) return;
    const o = file.options.find((x) => x.name === el.option), e = o && el.path && find(parse(o.html), el.path);
    if (!o || (el.path && !e) || el.label === "Scene") return setEl(null); // a scene may start somewhere else now
    if (e) { const now = describe(e, el.option); if (/^(3D object|Drawing)$/.test(el.label)) return; if (now.label !== el.label) setEl(null); else if (now.html !== el.html) setEl(now); }
  }, [file]);

  const go = useCallback((name: string) => { touched.current = Date.now(); setCur(name); setEl(null); setCompare(false); }, [setEl]);
  const moving = moves(open?.html);
  // Claude writes the scenes first, before there is anything to see.
  const writing = draft.working && sketch && (!open || sketch.option === open.name) ? sketch.html : "";
  const scenes = useMemo(() => { const plan = writing ? scenesOf(writing) : []; return plan.length ? plan : open && moving ? scenesOf(open.html, seconds) : []; }, [writing, open?.html, moving, seconds]);
  const total = scenes.at(-1)?.end ?? seconds, film = draft.video || moving || scenes.length > 0;
  /** The moment a scene shows on the timeline: things have arrived, and the next has not begun. */
  const still = (s: Scene) => s.t + (s.end - s.t) * 0.7;
  const jump = useCallback((t: number) => { touched.current = Date.now(); setPlaying(false); setCompare(false); clock.set(t); }, [clock]);
  /** To the scene before or after the one on screen. */
  const hop = useCallback((way: 1 | -1) => { const to = scenes[sceneAt(scenes, clock.t) + way]; if (to) jump(still(to)); }, [scenes, clock, jump]);
  const toggle = useCallback(() => { touched.current = Date.now(); setCompare(false); setPlaying((p) => !p); }, []);
  const playable = moving && !draft.working; // half a video is nothing to play
  const pickScene = (i: number, t: number) => { const s = scenes[i]; jump(t); if (open && !off) setEl({ option: open.name, label: "Scene", text: `${span(s)}${s.name ? ` · ${s.name}` : ""}`, html: `the scene from ${s.t.toFixed(2)} s to ${s.end.toFixed(2)} s${s.name ? `, “${s.name}”` : ""}` }); };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      const at = options.findIndex((o) => o.name === open?.name);
      const way = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (way && scenes.length && !compare) { e.preventDefault(); hop(way); }
      else if (way) { const to = options[at + (e.key === "ArrowRight" ? 1 : -1)]; if (to) { e.preventDefault(); go(to.name); } }
      if (e.key === "Escape") { setEl(null); setCompare(false); }
      if (e.key === "c" && options.length > 1) setCompare((c) => !c);
      if (e.key === " " && playable && !(e.target as HTMLElement).closest?.("button:not(.tl button)")) { e.preventDefault(); toggle(); }
      const z = (Object.keys(SIZES) as Size[])[Number(e.key) - 1];
      if (z) setSize(z);
    };
    addEventListener("keydown", down);
    return () => removeEventListener("keydown", down);
  }, [options, open?.name, go, setEl, scenes, compare, playable, clock, hop, toggle]);

  // Shows the motion once when a moving design opens, and when Claude has finished one.
  const shown = useRef("");
  useEffect(() => { if (!draft.working || shown.current !== open?.name) clock.set(Infinity); shown.current = open?.name ?? ""; setPlaying(playable); setWhy(false); }, [open?.name, moving, draft.working]);
  // What plays is not what is there any more.
  useEffect(() => { if (draft.working) setPlaying(false); }, [open?.html]);
  useEffect(() => { if (compare) setPlaying(false); }, [compare]);
  useEffect(() => { if (options.length < 2) setCompare(false); }, [options.length]);
  // Waiting is watching: the playhead glides with Claude, unless the user has just looked at something. To the second it writes about, through the moments it checks, and when a change is in, to where that change shows.
  const step = draft.working && (sketch?.option === open?.name || at === number || !open) ? chat.findLast((c) => c.role === "claude")?.steps?.findLast((s) => s.state === "on") : undefined;
  const hand = step?.moments ?? [], checks = !step?.edit && hand.length > 1, [seeing, setSeeing] = useState<number | null>(null), [fresh, setFresh] = useState<number | "all" | null>(null), glide = useRef(0);
  const lead = useCallback((to: number) => {
    cancelAnimationFrame(glide.current);
    if (Date.now() - touched.current < 5000) return;
    const from = Math.min(clock.t, total), start = performance.now(), ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650;
    const next = () => { if (touched.current > performance.timeOrigin + start) return; const k = ms ? Math.min(1, (performance.now() - start) / ms) : 1; clock.set(from + (to - from) * (1 - (1 - k) ** 3)); if (k < 1) glide.current = requestAnimationFrame(next); };
    next();
  }, [clock, total]);
  useEffect(() => () => cancelAnimationFrame(glide.current), [draft.working, open?.name]);
  useEffect(() => { if (step?.edit && hand.length && scenes.length && !compare) { const s = scenes[sceneAt(scenes, hand[0])]; lead(Math.min(hand[0] + 0.3, (hand[0] + s.end) / 2)); } }, [step?.edit, hand.join(), scenes.length]);
  useEffect(() => {
    if (!checks || !scenes.length || compare) return;
    let i = 0;
    const go = () => { const t = hand[i++ % hand.length]; setSeeing(t); lead(Math.min(t, total)); };
    go();
    const timer = setInterval(go, 1100);
    return () => { clearInterval(timer); setSeeing(null); };
  }, [checks, hand.join(), scenes.length, compare]);
  const page = useRef<Document | null>(null), saved = useRef(file.options);
  useEffect(() => {
    const was = saved.current.find((o) => o.name === open?.name)?.html, now = file.options.find((o) => o.name === open?.name)?.html;
    saved.current = file.options;
    if (!draft.working || !was || !now || was === now || !page.current || !scenes.length || compare) return;
    const t = changeShows(was, now, page.current);
    if (t !== null) lead(t);
    setFresh(t ?? "all");
  }, [file]);
  useEffect(() => { if (fresh === null) return; const t = setTimeout(() => setFresh(null), 1600); return () => clearTimeout(t); }, [fresh, file]);
  const verdict = open && draft.marks?.[open.name];
  const rate = (like: boolean | null, reason = "") => { setWhy(like === false && !reason); return api.post(draft.id, "rate", { option: open?.name, like, why: reason }).catch(fail); };
  const ask = (t: string) => { send(t, {})?.catch(() => {}); };
  const mine = job?.id === draft.id ? job : null, many = file.options.length, off = !many || draft.working || !!mine;
  const target = useMemo(() => { const o = file.options.find((x) => x.name === el?.option); return o && el?.path ? find(parse(o.html), el.path) : null; }, [file, el]);
  // The selected thing, if it is something that can be saved: a drawing, or an object in a 3D scene.
  const selected = useMemo((): Saveable | null => {
    if (!target || !el) return null;
    if (el.label !== "3D object") { const e = [...ancestors(target)].filter((x) => x.matches("[data-asset]")).at(-1); return e ? drawing(e) : null; }
    const s = modelled(file.options.find((x) => x.name === el.option)?.html ?? "").map((x) => ({ x, n: partOf([...x.items, ...Object.values(x.objects ?? {})], el.text) })).find((x) => x.n);
    return s ? { name: el.text, object: carry(standalone({ ...s.x.objects, " ": { parts: [{ ...s.n, at: undefined, turn: undefined, move: undefined, spin: undefined }] } }, " "), target.ownerDocument) } : null;
  }, [target, el, file]);
  const keep = (x: Saveable) => (x.object ? api.keepObject(brand!.id, x.name, x.object) : api.keepDrawing(brand!.id, x.name, x.html!));
  const music = useMemo(() => /<script\b(?=[^>]*\bdata-sound\b)[^>]*>([\s\S]*?)<\/script>/i.exec(open?.html ?? "")?.[1] ?? "", [open?.html]);
  // While Claude writes the page again, the sound that is saved stays where it is.
  const heard = useRef<{ src: string | null; music: string }>({ src: null, music: "" });
  if (!writing) heard.current = open && music && seconds ? { src: `/sound/${draft.id}/${open.name}?seconds=${seconds}&v=${draft.current}`, music } : { src: null, music: "" };
  const compares = options.length > 1 && <button aria-pressed={compare} aria-label="Compare" title="See all of them next to each other  C" onClick={() => setCompare(!compare)}><Columns2 />{!film && "Compare"}</button>;
  const opinion = <>
    {verdict?.like === false && <button title="Claude changes this design now" onClick={() => ask(`Improve design ${number}${verdict.why ? `. What is wrong with it: ${verdict.why.toLowerCase()}` : ": I do not like it yet. Try a clearly better version of the same idea"}.`)}>Improve it now</button>}
    <button aria-label="Good design" title="Claude aims for more like this" aria-pressed={verdict?.like === true} onClick={() => rate(verdict?.like === true ? null : true)}><ThumbsUp /></button>
    <button aria-label="Not good" title="Claude avoids this next time" aria-pressed={verdict?.like === false} onClick={() => rate(verdict?.like === false ? null : false)}><ThumbsDown /></button>
  </>;
  const save = (b: object, what = "images") => { setMenu(false); api.post(draft.id, what, b).catch(fail); };
  const { w, h } = SIZES[size], more = many > 0 && many < 12 && !waiting;
  const another = () => { send("Add one more design with a different idea and layout. Keep the others as they are.", {})?.catch(() => {}); };

  return (
    <section className="stage" aria-label="Image">
      <header>
        <History draft={draft} restore={restore} />
        <span className="grow" />
        <div className="sizes" role="radiogroup" aria-label="Size" onKeyDown={arrows}>
          {(Object.entries(SIZES) as [Size, (typeof SIZES)[Size]][]).map(([z, s], i) => <button key={z} role="radio" aria-checked={z === size} tabIndex={z === size ? 0 : -1} title={`${s.w} × ${s.h}  ${i + 1}`} onClick={() => setSize(z)}><i style={{ aspectRatio: `${s.w}/${s.h}`, [s.w > s.h ? "width" : "height"]: 12 }} />{s.name}</button>)}
        </div>
        <span className="grow" />
        <Pop open={menu} set={setMenu} cls="prime" label={mine ? `Exporting ${mine.progress ?? 0}%` : "Export"}>
          <div className="opts">
            {draft.working ? <p>Claude is still working. You can export when it is done.</p> : mine ? <p>Making your files…</p> : !many ? <p>There is nothing to export yet.</p> : null}
            {moving && <button disabled={off} onClick={() => save({ option: open?.name, size }, "film")}><b>This video</b><span>{SIZES[size].name}, {w} × {h} MP4{/\bdata-sound\b/.test(open?.html ?? "") ? ", with sound" : ", no sound"}</span></button>}
            <button disabled={off} onClick={() => save({ option: open?.name, size })}><b>This image</b><span>{SIZES[size].name}, {w} × {h} PNG</span></button>
            <button disabled={off} onClick={() => save({ option: open?.name })}><b>This design in every size</b><span>{file.sizes.length} images</span></button>
            {many > 1 && <button disabled={off} onClick={() => save({})}><b>Everything</b><span>{many} designs in every size, {many * file.sizes.length} images</span></button>}
            {Object.keys(draft.exports ?? {}).length > 0 && <button className="sep" onClick={() => { setMenu(false); api.post(draft.id, "folder").catch(fail); }}><b>{FOLDER}</b><span>Your exports are in Downloads › Ghostwand</span></button>}
          </div>
        </Pop>
      </header>

      <Space>
        {(W, H) => {
          const k = Math.min((W - 6) / w, (H - 6) / h), box = { w: w * k, h: h * k };
          if (compare && options.length > 1) return <Compare options={options} size={size} W={W} H={H} marks={draft.marks} busy={off} open={go} like={(option, on) => api.post(draft.id, "rate", { option, like: on ? true : null, why: "" }).catch(fail)} drop={(option) => api.post(draft.id, "drop", { option }).catch(fail)} />;
          return open ? <Artboard key={size} page={page} html={open.html} size={size} option={open.name} box={box} el={el} setEl={(x) => { touched.current = Date.now(); setEl(x); }} off={draft.working} busy={draft.working && (sketch?.option === open.name || at === number)} lit={lit === open.name} clock={clock} playing={playing} ended={() => setPlaying(false)} measured={setSeconds} sound={/\bdata-sound\b/.test(open.html) && !muted ? (n) => `/sound/${draft.id}/${open.name}?seconds=${n}&v=${draft.current}` : undefined} />
            : draft.working ? <LoadingArt w={box.w} h={box.h} />
            : <p className="quiet">Describe the ad in the chat and it appears here.</p>;
        }}
      </Space>

      {(open || draft.working) && <div className="foot">
        {el?.path && target && !draft.working ? <Picked key={`${el.option}${el.path}`} el={el} save={brand && selected ? () => keep(selected) : undefined} fail={fail} quick={(q) => send(q, { el })?.catch(() => {})} close={() => setEl(null)} />
        : why ? <div className="review"><span className="quiet">What is wrong with it?</span><span className="grow" />{["Too much text", "Too plain", "Too busy", "Wrong tone", "Looks generic", "Bad picture"].map((r) => <button key={r} onClick={() => { rate(false, r); setWhy(false); }}>{r}</button>)}<button onClick={() => setWhy(false)}>Skip</button></div>
        : film ? <div className="review deck">
          <div>
            {options.length > 1 && <div className="vars" role="radiogroup" aria-label="Variations" onKeyDown={arrows}>{options.map((o, i) => <button key={o.name} role="radio" aria-checked={o === open} tabIndex={o === open ? 0 : -1} aria-label={`Design ${i + 1}`} title={`Design ${i + 1}`} onClick={() => go(o.name)}>{i + 1}{draft.working && (sketch?.option === o.name || at === i + 1) && <i />}</button>)}</div>}
            {moving && total > 0 ? <Time clock={clock} seconds={total} /> : !open && <i className="bone time" />}
            {heard.current.src && <button aria-label={muted ? "Turn sound on" : "Turn sound off"} title={muted ? "Turn sound on" : "Turn sound off"} onClick={() => setMuted(!muted)}>{muted ? <VolumeX /> : <Volume2 />}</button>}
          </div>
          <div>
            <button aria-label="Scene before" title="Scene before  ←" disabled={!scenes.length} onClick={() => hop(-1)}><SkipBack /></button>
            <button className="play1" aria-label={playing ? "Pause" : "Play"} title={draft.working ? "You can play it when Claude is done" : `${playing ? "Pause" : "Play"}  Space`} disabled={!playable} onClick={toggle}>{playing ? <Pause /> : <Play />}</button>
            <button aria-label="Next scene" title="Next scene  →" disabled={!scenes.length} onClick={() => hop(1)}><SkipForward /></button>
          </div>
          <div>{!draft.working && many > 0 && opinion}{compares}{more && <button aria-label="Another variation" title="Ask Claude for another one with a different idea" onClick={another}><Plus /></button>}</div>
        </div>
        : !draft.working && <div className="review">
          {open && many > 0 && <>
            <button title="Claude adds motion. Then you can export it as a video." onClick={() => ask(`Animate design ${number}. Keep its idea, words and final look.`)}><Play />Animate</button>
            <span className="grow" />
            <span className="quiet">{verdict ? (verdict.like ? "More like this next time" : verdict.why ? `Noted: ${verdict.why.toLowerCase()}` : "Less like this next time") : ""}</span>{opinion}
          </>}
        </div>}
        {!film && <div className="top1"><h3>Variations</h3><span className="grow" />{compares}</div>}
        {film ? (scenes.length > 0 ? <Timeline scenes={scenes} clock={clock} at={checks ? (seeing === null ? [] : [seeing]) : hand} fresh={fresh} doing={doing} sel={el?.label === "Scene" ? el.text.split(" · ")[0] : ""} pick={pickScene} scrub={jump} still={still} muted={muted}
            sound={heard.current.src} take={heard.current.music}
            tile={(t, a, b) => { const k = Math.max(a / w, b / h); return !writing && open ? <div style={{ translate: `0 ${(b - h * k) * 0.6}px` }}><Frame html={open.html} size={size} width={w * k} at={t} /></div> : <i className="bone" />; }}
            waiting={draft.working && !file.options.some((o) => o.name === open?.name)} />
          : draft.working ? <LoadingTimeline /> : <p className="quiet none">The scenes of your video appear here.</p>)
        : <div className="strip">
          {options.map((o, i) => (
            <div key={o.name} className={o === open ? "on" : ""}>
              <button onClick={() => go(o.name)} aria-label={`Design ${i + 1}`} aria-current={o === open}><div className="art"><Frame html={o.html} size="square" width={56} />{moves(o.html) && <Play className="mov" />}{draft.working && (sketch?.option === o.name || at === i + 1) && <b className="hand1" title={doing} />}</div></button>
              {draft.exports?.[o.name] && <i className={`exp ${draft.exports[o.name].state}`} title={draft.exports[o.name].state === "same" ? "Exported" : "Changed since you exported it"}><Check /></i>}
              {many > 1 && !draft.working && <button className="del" aria-label={`Remove design ${i + 1}`} title="Remove. Undo brings it back." onClick={() => api.post(draft.id, "drop", { option: o.name }).catch(fail)}><Trash2 /></button>}
            </div>
          ))}
          {Array.from({ length: waiting }, (_, i) => <div key={i} className="wait"><div className="art" /></div>)}
          {more && <button className="plus" title="Ask Claude for another variation" aria-label="Another variation" onClick={another}><Plus /></button>}
        </div>}
      </div>}
    </section>
  );
}

const QUICK: Record<string, string[]> = { Headline: ["Shorter", "Bigger", "Stronger wording", "3 other wordings"], Picture: ["Bigger", "Crop closer"], Button: ["More visible", "Other wording", "Remove it"] };
const ASK: Record<string, string> = { "3 other wordings": "Suggest 3 other wordings for this in the chat. Do not change the image yet." };

type Saveable = { name: string; html?: string; object?: { parts: any[] } };
function* ancestors(e: Element | null) { for (; e; e = e.parentElement) yield e; }
/** The part of a scene with this id, however deep. */
const partOf = (parts: any[], id: string): any => { for (const p of parts) { if (!p || typeof p !== "object") continue; if (p.id === id) return p; const n = partOf(Array.isArray(p.parts) ? p.parts : [], id); if (n) return n; } return null; };

/** What is selected, and quick ways to say something about it. Every change goes through the chat. */
function Picked({ el, quick, save, fail, close }: { el: El; quick: (q: string) => void; save?: () => Promise<unknown>; fail: (e: unknown) => void; close: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="review picked">
      <b>{el.label}</b><span className="quiet" title={el.text || undefined}>{el.text ? `“${el.text}”` : "Say in the chat what to change"}</span><span className="grow" />
      {(QUICK[el.label] ?? ["Bigger", "Smaller", "Move it", "Remove it"]).map((q) => <button key={q} onClick={() => quick(ASK[q] ?? q)}>{q}</button>)}
      {save && <button disabled={saved} title="Keep it with this product, to use in other designs" onClick={() => { setSaved(true); save().catch((e) => { setSaved(false); fail(e); }); }}>{saved ? "Saved" : "Save to product"}</button>}
      <button aria-label="Deselect" onClick={close}><X /></button>
    </div>
  );
}
