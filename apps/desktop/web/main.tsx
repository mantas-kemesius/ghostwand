import { Paperclip, X, Archive, ArchiveRestore, ArrowUp, ChevronRight, Clapperboard, Image as Picture, Monitor, Moon, Pencil, Plus, Search, Settings, Sparkle, SquarePen, Sun, Trash2 } from "lucide-react";
import { StrictMode, type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import type { Change } from "../shared/change.ts";
import { AdStage, type Sketch } from "./AdStage";
import { Object3D } from "./Object3D";
import { IMAGES, api, type FullImage, type At, type Brand, type ChatItem, type Draft, type El, type Job, type Limits, type Theme, type Update } from "./api";
import { UpdateBanner } from "./Update";
import { Badge, BrandSheet } from "./Brand";
import { Drawing } from "./Drawing";
import { Chat } from "./Chat";
import { Pop, arrows } from "./History";
import { doing as now } from "../shared/steps.ts";
import { Palette } from "./Palette";
import { ProductPick } from "./Pick";
import { isProduct, links, ownerOf } from "../shared/links.ts";
import { Reading, Welcome, type Import } from "./Welcome";
import { OS, keys } from "./os";

type Toast = { text: string; act?: { name: string; run: () => void } } | null;
type Live = { changes: Change[]; mine?: boolean; tick: number };

function App() {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null), [update, setUpdate] = useState<Update | null>(null);
  const [id, setId] = useState(() => location.hash.slice(1));
  const [full, setFull] = useState<FullImage | null>(null);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [studio, setStudio] = useState(false);
  const [theme, setTheme] = useState<Theme>("system");
  const [sheet, setSheet] = useState<Brand | null | undefined>(undefined); // undefined: closed, null: a new product
  const [welcome, setWelcome] = useState(false);
  const [progress, setProgress] = useState<Import>(null);
  const [el, setEl] = useState<El | null>(null);
  const [sketch, setSketch] = useState<Sketch>(null);
  const [live, setLive] = useState<Live>({ changes: [], tick: 0 });
  const [job, setJob] = useState<(Job & { id: string }) | null>(null);
  const [doing, setDoing] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<Toast>(null), say = useCallback((text: string, act?: { name: string; run: () => void }) => setToast({ text, act }), []);
  const [made, setMade] = useState<Brand | null>(null); // the product that was just added
  const [offline, setOffline] = useState(false);
  const [reel, setReel] = useState(() => Number(localStorage.getItem("reel")) || Math.round((innerWidth - 256) * 0.54));
  useEffect(() => localStorage.setItem("reel", String(reel)), [reel]);
  const saved = useRef<(b: Brand) => void>(() => {});
  const cur = useRef(id);
  const names = useRef<Record<string, string>>({});
  names.current = Object.fromEntries((drafts ?? []).map((d) => [d.id, d.title]));
  cur.current = id;

  const fail = useCallback((e: unknown) => { const t = String((e as Error)?.message ?? e); setToast({ text: /Failed to fetch|NetworkError/.test(t) ? "Ghostwand did not answer. Try again in a moment." : t }); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.act ? 12_000 : 6000); return () => clearTimeout(t); }, [toast]);

  const refresh = useCallback(async () => {
    const s = await api.state();
    setDrafts(s.drafts); setDoing(Object.fromEntries(s.drafts.map((d) => [d.id, d.doing ?? ""]))); setLimits(s.limits); setUpdate(s.update); setBrands(s.brands); setTheme(s.theme); setStudio(s.studio); document.documentElement.toggleAttribute("data-live", !!s.dev); if (s.welcome) setWelcome(true);
    if (cur.current && !s.drafts.some((d) => d.id === cur.current)) { location.hash = ""; setId(""); }
  }, []);
  const open = useCallback((next: string) => { history.replaceState(null, "", next ? `#${next}` : " "); setId(next); }, []);
  useEffect(() => { const h = () => setId(location.hash.slice(1)); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);

  useEffect(() => {
    setEl(null); setSketch(null); setLive({ changes: [], tick: 0 }); setFull(null);
    if (!id) return;
    let on = true;
    api.get(id).then((f) => on && setFull(f), (e) => { if (on) { fail(e); open(""); } });
    return () => { on = false; };
  }, [id, fail, open]);

  useEffect(() => {
    const es = new EventSource("/events");
    // Anything missed while disconnected is fetched again.
    es.onopen = () => { setOffline(false); refresh().catch(fail); if (cur.current) { const x = cur.current; api.get(x).then((f) => cur.current === x && setFull(f)).catch(() => {}); } };
    es.onerror = () => setOffline(true);
    es.onmessage = (ev) => {
      const m = JSON.parse(ev.data), here = m.id === cur.current;
      if (m.type === "dev") {
        if (m.what === "style") { const l = document.querySelector<HTMLLinkElement>('link[href^="/style.css"]')!, n = l.cloneNode() as HTMLLinkElement; n.href = `/style.css?${Date.now()}`; n.onload = () => l.remove(); l.after(n); }
        else if (m.what === "page") location.reload();
        else say(`Code error: ${m.error}`);
      }
      if (m.type === "import") setProgress(m.progress);
      if (m.type === "limits") setLimits(m.limits);
      if (m.type === "update") setUpdate(m.update);
      if (m.type === "draft") {
        setDrafts((l) => { const r = (l ?? []).filter((d) => d.id !== m.draft.id); return [...r, m.draft].sort((a, b) => b.updatedAt - a.updatedAt); });
        if (m.draft.id === cur.current && !m.draft.working) { setSketch(null); }
        if (m.draft.id === cur.current) setFull((f) => f && { ...f, draft: m.draft });
      }
      if (m.type === "removed") setDrafts((l) => (l ?? []).filter((d) => d.id !== m.id));
      if (m.type === "chat") {
        const it = m.item as ChatItem, over = it.role === "claude" && (it.state === "done" || it.state === "error"), name = names.current[m.id] ?? "Your project";
        const news = it.state === "done" ? `“${name}” is ready` : it.why === "limit" ? `“${name}” is waiting: your Claude plan is used up for now` : `“${name}” did not finish`;
        // Tell the user how it ended when they are in another app, or in another project.
        if (over && !document.hasFocus()) new Notification(it.state === "done" ? `${name} is ready` : `${name} did not finish`, { body: it.state === "done" ? it.text : it.error, silent: false }).onclick = () => { focus(); open(m.id); };
        else if (over && !here) say(news, { name: "Open", run: () => open(m.id) });
        if (m.item.role === "claude") setDoing((d) => ({ ...d, [m.id]: now(m.item) }));
        if (here) setFull((f) => {
          if (!f) return f;
          const k = f.chat.findIndex((c) => c.id === m.item.id);
          return { ...f, chat: k < 0 ? [...f.chat, m.item] : f.chat.map((c, i) => (i === k ? m.item : c)) };
        });
      }
      if (m.type === "chat-gone" && here) setFull((f) => f && { ...f, chat: f.chat.filter((c) => c.id !== m.item) });
      if (m.type === "brand-gone") setBrands((l) => l.filter((b) => b.id !== m.id));
      if (m.type === "brand") saved.current(m.brand);
      if (m.type === "sketch" && here) { setSketch({ option: m.option, html: m.html }); }
      if (m.type === "file" && here) { setSketch(null); setFull((f) => f && ({ ...f, file: m.file })); setLive((l) => ({ changes: m.changes, mine: m.mine, tick: l.tick + 1 })); }
      if (m.type === "job") {
        setJob(m.job.state === "on" ? { ...m.job, id: m.id } : null);
        if (m.job.state === "error" && m.job.error !== "Stopped") say(m.job.error);
        if (m.job.state === "done") {
          if (m.job.kind === "voice") say("Voice recorded");
          else {
            const what = m.job.count ? `${m.job.count === 1 ? "Your image is" : `Your ${m.job.count} images are`} ready` : "Your video is ready", show = () => api.post(m.id, "folder").catch(fail);
            say(`${what}, in Downloads › Ghostwand`, { name: "Show in Finder", run: show });
            // A video takes minutes, and people do other things meanwhile.
            if (!document.hasFocus()) new Notification(what, { body: `${names.current[m.id] ?? "Your project"} · in Downloads › Ghostwand` }).onclick = show;
          }
        }
      }
    };
    return () => es.close();
  }, [refresh, fail, open, say]);
  // What is on screen has been seen.
  useEffect(() => { const look = () => { if (id && full?.draft.id === id && full.draft.news && document.hasFocus()) api.post(id, "looked").catch(() => {}); }; look(); addEventListener("focus", look); return () => removeEventListener("focus", look); }, [id, full?.draft.id, full?.draft.news]);

  useEffect(() => { document.title = full ? `${full.draft.working ? "● " : ""}${full.draft.title} · Ghostwand` : "Ghostwand"; }, [full]);

  const sendMessage = useCallback((text: string, at: At) => { if (cur.current) return api.post(cur.current, "message", { text, ...at }).catch((e) => { fail(e); throw e; }); }, [fail]);

  saved.current = (b: Brand) => { setBrands((l) => [...l.filter((x) => x.id !== b.id), b].sort((a, c) => a.name.localeCompare(c.name))); setFull((f) => (f?.brand?.id === b.id ? { ...f, brand: b } : f)); };
  if (!drafts) return <div className="boot">{offline ? "Ghostwand stopped. Quit and open it again." : ""}</div>;
  const leave = (b?: Brand) => { if (b) { localStorage.setItem("product", b.id); setMade(b); } setWelcome(false); api.welcomed().catch(fail); };
  const begin = async (b: Brand, idea: string) => { const r = await api.create({ kind: "image", brand: b.id, title: short(idea), video: !IMAGES, idea: IMAGES ? `Design 3 ads: ${idea}` : `Make a video: ${idea}` }); leave(b); open(r.id); };
  const example = () => api.create({ kind: "example" }).then(({ id }) => { leave(); open(id); }, fail);
  const dialog = sheet !== undefined && <BrandSheet key={sheet?.id ?? "new"} brand={sheet} manual={welcome} added={setMade} progress={progress} close={() => setSheet(undefined)} saved={(b) => saved.current(b)} fail={fail} />;
  const said = toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.act && <button className="act" onClick={() => { toast.act!.run(); setToast(null); }}>{toast.act.name}</button>}<button aria-label="Close" onClick={() => setToast(null)}><X /></button></div>;
  const banner = update && <UpdateBanner key={update.version} update={update} busy={(drafts ?? []).some((d) => d.working) || job?.state === "on"} fail={fail} />;
  if (welcome) return <><Welcome brands={brands} made={made} progress={progress} edit={setSheet} close={leave} start={begin} example={example} fail={fail} />{dialog}{said}{banner}</>;
  return (
    <div className="app" style={{ "--reel": `${reel}px` } as CSSProperties}>
      <Side studio={studio} setStudio={setStudio} example={example} welcome={() => setWelcome(true)} drafts={drafts} brands={brands} theme={theme} setTheme={(t) => { setTheme(t); api.theme(t).catch(fail); }} id={id} doing={doing} limits={limits} open={open} say={say} fail={fail} />
      {!id && <Start progress={progress} made={made} brands={brands} edit={setSheet} open={open} fail={fail} />}
      {id && full && (
        <>
          <Chat key={`c${id}`} full={full} el={el} setEl={setEl} send={sendMessage} fail={fail} product={full.brand ? () => setSheet(full.brand) : undefined} />
          <div className="grip" role="separator" aria-orientation="vertical" aria-label="Resize the preview" aria-valuenow={reel} aria-valuemin={440} aria-valuemax={innerWidth - 580} tabIndex={0} title="Drag to resize. Double-click to reset." onDoubleClick={() => setReel(Math.round((innerWidth - 256) * 0.54))} onKeyDown={(e) => { const d = { ArrowLeft: 40, ArrowRight: -40 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); setReel((w) => Math.round(Math.min(innerWidth - 580, Math.max(440, w + d)))); } }} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={(e) => e.buttons && setReel(Math.round(Math.min(innerWidth - 580, Math.max(440, innerWidth - e.clientX))))} />
          <AdStage key={`a${id}`} full={full} live={live} sketch={sketch} el={el} setEl={setEl} send={sendMessage} job={job} fail={fail} />
        </>
      )}
      <Palette commands={[
        { name: "Make something new", run: () => open("") },
        ...drafts.filter((d) => d.id !== id).map((d) => ({ name: d.title, hint: brands.find((b) => b.id === d.brand)?.name ?? "", run: () => open(d.id) })),
        ...(id ? [{ name: "Write to Claude", hint: keys("L"), run: () => document.querySelector<HTMLTextAreaElement>(".compose textarea")?.focus() }, { name: "Rename this project", run: () => dispatchEvent(new Event("rename")) }, { name: "Show exported files", run: () => { api.post(id, "folder").catch(fail); } }] : []),
        ...brands.map((b) => ({ name: `Edit product: ${b.name}`, run: () => setSheet(b) })), { name: "New product", run: () => setSheet(null) },
        ...THEMES.map(([t, name]) => ({ name: `Appearance: ${name}`, run: () => { setTheme(t); api.theme(t).catch(fail); } })),
      ]} />
      {dialog}
      {said}
      {banner}
      {offline && <div className="toast warn" role="alert">Lost the connection to Ghostwand. Reconnecting…</div>}
    </div>
  );
}

/** A title from an idea, never cut inside a word. */
const short = (t: string) => { const all = t.trim().replace(/\s+/g, " "); return all.length > 60 ? `${all.slice(0, 60).replace(/\s+\S*$/, "")}…` : all; };
const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; };
const THEMES = [["system", "System", Monitor], ["light", "Light", Sun], ["dark", "Dark", Moon]] as const;

/** The user's own ElevenLabs key. It is checked, kept on this computer, and never shown again. */
function VoiceKey({ on, set, say }: { on: boolean; set: (on: boolean) => void; say: (t: string) => void }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = (key: string) => { setBusy(true); setError(""); api.voice(key).then((r) => { set(r.studio); setV(""); say(r.studio ? "Studio voice is ready. Ask for a voice in the chat." : "The key is removed"); }, (e) => setError((e as Error).message)).finally(() => setBusy(false)); };
  return <form className="key" onSubmit={(e) => { e.preventDefault(); if (v.trim()) save(v); }}><p>Studio voice</p>{on ? <div className="pair"><span>ElevenLabs is connected</span><button type="button" disabled={busy} onClick={() => save("")}>Remove</button></div>
    : <><input type="password" autoComplete="off" aria-label="ElevenLabs key" placeholder="Your ElevenLabs key" value={v} onChange={(e) => setV(e.target.value)} />{v.trim() && <button className="go" disabled={busy}>{busy ? "Checking…" : "Connect"}</button>}<p>Without one, your computer reads the lines. Recording uses your own credits.</p></>}{error && <p className="bad" role="alert">{error}</p>}</form>;
}
function Side({ studio, setStudio, example, welcome, drafts, brands, theme, setTheme, id, doing, limits, open, say, fail }: { studio: boolean; setStudio: (on: boolean) => void; example: () => void; say: (t: string, act?: { name: string; run: () => void }) => void; welcome: () => void; drafts: Draft[]; brands: Brand[]; theme: Theme; setTheme: (t: Theme) => void; id: string; doing: Record<string, string>; limits: Limits | null; open: (id: string) => void; fail: (e: unknown) => void }) {
  const [q, setQ] = useState(""), [menu, setMenu] = useState(false), [, tick] = useState(0), [old, setOld] = useState(false);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const nameOf = (d: Draft) => brands.find((b) => b.id === d.brand)?.name ?? "";
  const shown = drafts.filter((d) => `${d.title} ${nameOf(d)}`.toLowerCase().includes(q.trim().toLowerCase()));
  const active = q ? shown : shown.filter((d) => !d.settled), settled = q ? [] : shown.filter((d) => d.settled);
  const state = (d: Draft) => { const e = Object.values(d.exports ?? {}); return e.length && e.every((x) => x.state === "same") ? " · exported" : ""; };
  const changed = (d: Draft) => Object.values(d.exports ?? {}).some((x) => x.state === "changed");
  const news = { done: "Ready to look at", error: "Did not finish. Open to try again", limit: "Waiting: Claude plan used up" } as const;
  const settle = (d: Draft, on: boolean) => api.post(d.id, "settle", { on }).then(() => { if (on) say(`“${d.title}” is in the archive`, { name: "Undo", run: () => settle(d, false) }); }, fail);
  const w = limits?.unifiedWindows;
  const use = (label: string, u?: { utilization: number; resetsAt: number }) => u && <span className={u.utilization > 0.8 ? "hot" : ""} title={`How much of your Claude plan is used. It starts again ${new Date(u.resetsAt * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`}>{label} <b>{Math.round(u.utilization * 100)}%</b></span>;
  return (
    <nav className="side">
      <div className="bar0"><strong>Ghostwand</strong></div>
      <div className="find"><Search /><input aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} />
        <button aria-label="New" title="Make something new" className={id ? "" : "on"} onClick={() => open("")}><SquarePen /></button></div>
      <ul>
        {[...active, ...(settled.length ? [null] : []), ...(old ? settled : [])].map((d) => !d ? <li key="settled" className="fold"><button aria-expanded={old} onClick={() => setOld(!old)}><ChevronRight />Archive<span>{settled.length}</span></button></li> :
          <li key={d.id} className={`${d.id === id ? "on" : ""} ${d.news && !d.working && d.id !== id ? `news ${d.news}` : ""}`}>
            <button className="pick" onClick={() => open(d.id)} aria-current={d.id === id}>
              <span className="top"><Badge name={nameOf(d)} /><span>{nameOf(d)}</span>{d.working ? <em><i />Working</em> : d.news && d.id !== id ? <em><i /></em> : <time>{ago(d.updatedAt)}</time>}</span>
              <span className="t">{d.title}</span>
              <span className="s">{!d.video ? <Picture /> : <Clapperboard />}<span>{d.working ? doing[d.id] || "Thinking" : d.news && d.id !== id ? news[d.news] : changed(d) ? "Changed since export" : `${d.video ? "Video" : "Image"} · version ${d.current}${d.saved ? " · saved" : ""}${state(d)}`}</span></span>
            </button>
            {!d.working && <button className="del settle" aria-label={d.settled ? `Move back ${d.title}` : `Archive ${d.title}`} title={d.settled ? "Move back to your projects" : "Archive: keep it, but out of the way"} onClick={() => settle(d, !d.settled)}>{d.settled ? <ArchiveRestore /> : <Archive />}</button>}
            {!d.working && <button className="del" aria-label={`Delete ${d.title}`} title="Delete"
              onClick={() => { if (confirm(`Delete “${d.title}” and all its versions? This can't be undone. What you exported stays in Downloads.`)) api.del(d.id).then(() => d.id === id && open(""), fail); }}><Trash2 /></button>}
          </li>)}
        {!drafts.length && <li className="nil">Your projects will show up here.<button onClick={example}>Open an example</button></li>}
        {q && !shown.length && <li className="nil">Nothing called “{q}”</li>}
      </ul>
      <footer>
        <Pop open={menu} set={setMenu} label={<Settings />} title="Settings"><div className="opts"><p>Appearance</p>{THEMES.map(([t, name, Icon]) => <button key={t} role="menuitemradio" aria-checked={theme === t} className={`th ${theme === t ? "on" : ""}`} onClick={() => { setTheme(t); setMenu(false); }}><Icon /><b>{name}</b></button>)}<VoiceKey on={studio} set={setStudio} say={say} /><button className="th sep" onClick={() => { setMenu(false); welcome(); }}><Sparkle /><b>Show welcome</b></button></div></Pop>
        <span className="grow" />{w && <div className="use" title="How much of your Claude plan is used" aria-label="How much of your Claude plan is used"><span><span className="wide">Plan </span>used</span>{use("now", w.five_hour)}{use("week", w.seven_day)}</div>}
      </footer>
    </nav>
  );
}

/** The stand-in product of the server, for anything that is not about one. */
const NONE = "no-product";
function Start({ progress, made, brands, edit, open, fail }: { progress: Import; made: Brand | null; brands: Brand[]; edit: (b: Brand | null) => void; open: (id: string) => void; fail: (e: unknown) => void }) {
  const [kind, setKind] = useState<"image" | "reel">(() => { const k = localStorage.getItem("kind"); return IMAGES && k === "image" ? k : "reel"; });
  const [product, setProduct] = useState(() => localStorage.getItem("product") ?? "");
  useEffect(() => { if (made) setProduct(made.id); }, [made]);
  const [idea, setIdea] = useState(() => sessionStorage.getItem("idea") ?? "");
  useEffect(() => sessionStorage.setItem("idea", idea), [idea]);
  const [busy, setBusy] = useState(false), [over, setOver] = useState(false), [reading, setReading] = useState(false);
  // Pictures of ads or posts the user likes. They go along with the first message.
  const [refs, setRefs] = useState<File[]>([]), pickRef = useRef<HTMLInputElement>(null), like = (l?: Iterable<File> | null) => { const p = [...(l ?? [])].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type)); if (p.length) setRefs((r) => [...r, ...p].slice(0, 6)); return p.length > 0; };
  const box = useRef<HTMLTextAreaElement>(null);
  const brand = product === NONE ? brands.find((b) => b.id === NONE) : brands.find((b) => b.id === product) ?? brands[0], video = kind === "reel";
  useEffect(() => { localStorage.setItem("kind", kind); localStorage.setItem("product", product); }, [kind, product]);
  const go = async (text: string) => {
    if (busy) return;
    setBusy(true);
    const title = short(text);
    try {
      // A link to a product nobody told us about yet: read it first, so Claude knows what it is making this for.
      const site = links(text).find(isProduct);
      let use: Brand | undefined = site ? ownerOf(site, brands) : brand;
      if (site && !use) { setReading(true); use = await api.importLink(site); }
      setReading(false);
      const only = !!site && links(text).length === 1 && text.trim().replace(/^https?:\/\//, "").replace(/\/$/, "").length <= site.replace(/^https?:\/\//, "").length;
      const idea = only ? `${text.trim()}\n\n${video ? "Make the first video for it." : "Make the first image for it."}` : text.trim();
      if (use && use.id !== brand?.id) setProduct(use.id);
      const { id } = await api.create({ kind: "image", brand: use?.id ?? "", title: only ? use?.name ?? title : title, video, idea: refs.length ? "" : idea });
      if (refs.length) {
        const to = use?.id ?? NONE, names: string[] = [], had = new Set(use?.inspiration ?? []);
        for (const f of refs) for (const p of (await api.picture(to, f, true)).inspiration ?? []) if (!had.has(p)) { had.add(p); names.push(p); }
        await api.post(id, "message", { text: `${idea}\n\nTake inspiration from my picture${names.length === 1 ? "" : "s"} ${names.join(", ")}.` });
      }
      sessionStorage.removeItem("idea");
      open(id);
    } catch (e) { fail(e); setBusy(false); setReading(false); }
  };
  const ready = !!idea.trim() && !busy, hint = reading ? "Reading your website…" : busy ? "Starting…" : !ready ? "Write your idea first" : "Start with Claude";
  const start = () => { if (ready) go(idea); };
  return (
    <main className="start">
      <div className="bar0" />
      <div className="in">
        <h1>What should we make?</h1>
        {IMAGES && <div className="what" role="radiogroup" aria-label="What to make" onKeyDown={arrows}>{([["reel", "Video", Clapperboard], ["image", "Image", Picture]] as [typeof kind, string, typeof Picture][]).map(([k, name, Icon]) => <button key={k} role="radio" aria-checked={kind === k} tabIndex={kind === k ? 0 : -1} onClick={() => setKind(k)}><Icon />{name}</button>)}</div>}
        <form className={`idea ${over ? "drop" : ""}`} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); like(e.dataTransfer.files); }} onSubmit={(e) => { e.preventDefault(); start(); }}>
          <textarea ref={box} autoFocus rows={3} value={idea} onPaste={(e) => { if (like(e.clipboardData.files)) e.preventDefault(); }} onChange={(e) => setIdea(e.target.value)} placeholder={video ? "Paste a link to your website, or say what the video should show. Links to videos you like help too." : "Paste a link to your website, or say what the image is for. Links to ads you like help too."}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); start(); } }} />
          {refs.length > 0 && <div className="files refs">{refs.map((f, i) => <Ref key={i} file={f} drop={() => setRefs(refs.filter((x) => x !== f))} />)}</div>}
          <div className="row">
              <button type="button" className="clip" aria-label="Add pictures for inspiration" title="Ads, posts or screenshots you like. You can also paste or drop them here." onClick={() => pickRef.current?.click()}><Paperclip /></button><input ref={pickRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => { like(e.target.files); e.target.value = ""; }} />
              {!brands.some((b) => b.id !== NONE) ? <button type="button" className="need" title="Then Claude uses its facts, colors and pictures. You can also start without one." onClick={() => edit(null)}><Plus />Add your product</button> : <ProductPick brands={brands} none={NONE} value={brand?.id ?? NONE} onChange={setProduct} add={() => edit(null)} />}
            <span className="grow" />
            <button className="send" aria-label={hint} title={hint} disabled={!ready}><ArrowUp /></button>
          </div>
        </form>
        {reading && <div className="from"><Reading progress={progress} /></div>}
          {brand?.ideas?.length ? <ul className="eg">{brand.ideas.map((t) => <li key={t}><button onClick={() => { setIdea(t); box.current?.focus(); }}>{t}</button></li>)}</ul> : null}
          {brand && brand.id !== NONE ? <section className="kit">
            <header><h2>What Claude knows about {brand.name}</h2><button onClick={() => edit(brand)}><Pencil />Edit</button></header>
            <p>{brand.about || "Nothing yet. Add a few facts and pictures so the ads are about your product."}</p>
            <div className="have">{brand.colors.map((c) => <i key={c} style={{ background: c }} title={c} />)}{brand.pictures.map((p) => <img key={p} src={`/brand/${brand.id}/${encodeURIComponent(p)}`} alt={p} title={p.replace(/\.\w+$/, "")} />)}{brand.drawings.map((f) => <Drawing key={f} src={`/brand/${brand.id}/${f}`} />)}{brand.models.map((m) => <Object3D key={m} src={`/brand/${brand.id}/${m}`} />)}</div>
          </section> : null}
      </div>
    </main>
  );
}

function Ref({ file, drop }: { file: File; drop: () => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u); }, [file]);
  return <span>{src && <img src={src} alt="" />}<button type="button" aria-label={`Leave out ${file.name}`} onClick={drop}><X /></button></span>;
}

document.documentElement.dataset.os = OS;
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
