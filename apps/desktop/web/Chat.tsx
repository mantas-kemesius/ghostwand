import { ArrowUp, Check, ChevronRight, ListPlus, Minus, Paperclip, Pencil, Square, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, type At, type ChatItem, type El, type FullImage } from "./api";
import { gather, tidy } from "../shared/steps.ts";
import { Badge } from "./Brand";
import { parent } from "./History";
import { ModelPick } from "./Pick";

const ADS = ["Three designs for the feature people miss most", "One bold headline, one screen, nothing else", "An ad for someone using three different apps today"];

export function Chat({ full, el, setEl, send, fail, product }: { full: FullImage; el: El | null; setEl: (e: El | null) => void; send: (t: string, at: At) => Promise<unknown> | undefined; fail: (e: unknown) => void; product?: () => void }) {
  const { draft, chat } = full, name = full.brand?.name ?? "";
  const pick = useRef<HTMLInputElement>(null);
  const clear = () => { setEl(null); };
  const [text, setText] = useState(() => sessionStorage.getItem(`text:${draft.id}`) ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true), top = useRef(0);
  useEffect(() => sessionStorage.setItem(`text:${draft.id}`, text), [text, draft.id]);
  useLayoutEffect(() => { const t = box.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(200, t.scrollHeight)}px`; } }, [text]);
  // Follows the newest message, unless the user has scrolled up to read.
  const follow = useCallback(() => { const l = log.current; if (!l) return; if (l.scrollHeight - l.scrollTop - l.clientHeight < 4) stick.current = true; if (stick.current) { l.scrollTop = l.scrollHeight; top.current = l.scrollTop; } }, []);
  useLayoutEffect(follow, [chat]);
  // Also when something grows by itself: a picture that loads, words that wrap, the box below that gets taller.
  const grows = useRef<ResizeObserver | null>(null);
  useEffect(() => { grows.current = new ResizeObserver(follow); return () => grows.current?.disconnect(); }, [follow]);
  useEffect(() => { const l = log.current, o = grows.current; if (l && o) for (const e of [l, ...l.children]) o.observe(e); }, [chat]);
  useEffect(() => { if (el) box.current?.focus({ preventScroll: true }); }, [el?.option, el?.path?.join()]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "l") { e.preventDefault(); box.current?.focus(); } };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    const h = (e: Event) => { setText((t) => `${t}${t && !/\s$/.test(t) ? " " : ""}${(e as CustomEvent<string>).detail}`); box.current?.focus(); };
    addEventListener("compose", h);
    return () => removeEventListener("compose", h);
  }, []);
  const go = (t = text) => {
    if (!t.trim()) return;
    stick.current = true;
    if (t === text) setText("");
    send(t, { el })?.catch(() => t === text && setText(t));
  };
  const attach = async (f?: File) => { if (!f || !full.brand) return; try { const was = full.brand.inspiration ?? [], b = await api.picture(full.brand.id, f, true), n = b.inspiration?.find((p) => !was.includes(p)); setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}Take inspiration from my picture ${n}. `); box.current?.focus(); } catch (e) { fail(e); } };
  const [name1, setName1] = useState<string | null>(null), [over, setOver] = useState(false);
  useEffect(() => { const h = () => setName1(draft.title); addEventListener("rename", h); return () => removeEventListener("rename", h); }, [draft.title]);
  const rename = () => { const t = name1?.trim(); setName1(null); if (t && t !== draft.title) api.post(draft.id, "rename", { title: t }).catch(fail); };
  const pictures = (l?: DataTransfer | null) => (full.brand ? [...(l?.files ?? [])].filter((f) => /^image\//.test(f.type)) : []);
  const last = chat.at(-1), waits = chat.some((c) => c.state === "queued");
  const chip = el ? [el.label, el.text || "Selected"] : null;
  return (
    <section className="chat" aria-label="Chat with Claude">
      <header className="bar0"><button className="proj" disabled={!product} title={product && "What Claude knows about this product"} onClick={product}><Badge name={name} />{name}</button><i>/</i>{name1 === null ? <button className="title" title="Click to rename" onClick={() => setName1(draft.title)}><h1>{draft.title}</h1><Pencil /></button> : <input className="title" autoFocus aria-label="Name of this project" maxLength={80} value={name1} onFocus={(e) => e.target.select()} onChange={(e) => setName1(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") { e.stopPropagation(); setName1(null); } }} />}</header>
      <div className="log" ref={log} onScroll={(e) => {
        // Any move up is the user reading; back at the bottom it follows again.
        const l = e.currentTarget, gap = l.scrollHeight - l.scrollTop - l.clientHeight;
        if (l.scrollTop < top.current && gap > 4) stick.current = false; else if (gap < 24) stick.current = true;
        top.current = l.scrollTop;
      }} onClickCapture={(e) => { if ((e.target as Element).closest("[aria-expanded], .looks a, summary")) stick.current = false; /* what was opened stays in view */ }}>
        {!chat.length && (
          <div className="empty">
            <h2>Say what you want different</h2>
            <p>Claude designs the ads and you watch them appear. Click anything in one to talk about just that.</p>
            {ADS.map((i) => <button key={i} onClick={() => go(i)}>{i}</button>)}
          </div>
        )}
        {chat.map((m) => (m.role === "you" ? <You key={m.id} m={m} remove={() => api.post(draft.id, "unsend", { item: m.id }).catch(fail)} again={() => api.post(draft.id, "unsend", { item: m.id }).then(() => { stick.current = true; return send(m.text, { el: m.el }); }).catch(fail)} /> : <Claude key={m.id} m={m} full={full} fail={fail} retry={m === last && !draft.working ? () => { const y = chat[chat.indexOf(m) - 1]; return y && send(y.text, { el: y.el }); } : undefined} />))}
      </div>
      <form className={`compose ${over ? "over" : ""}`} onDragOver={(e) => { if (full.brand && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { setOver(false); e.preventDefault(); attach(pictures(e.dataTransfer)[0]); }} onSubmit={(e) => { e.preventDefault(); go(); }}>
        {chip && <div className="chip"><b>{chip[0]}</b><span>{chip[1]}</span><button type="button" aria-label="Talk about all of it" onClick={clear}><X /></button></div>}
        <textarea ref={box} rows={1} value={text} onPaste={(e) => { const p = pictures(e.clipboardData)[0]; if (p) { e.preventDefault(); attach(p); } }} onChange={(e) => setText(e.target.value)} aria-label="Message to Claude"
          placeholder={draft.working ? "Add something for Claude to do next…" : chip ? "What should change here?" : "What should change?"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } if (e.key === "Escape") { if (chip) clear(); else box.current?.blur(); } }} />
        <div className="row">
          {full.brand && <><button type="button" className="clip" aria-label="Add a picture for inspiration" title="Show Claude a picture for inspiration. You can also paste or drop one here." onClick={() => pick.current?.click()}><Paperclip /></button><input ref={pick} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} /></>}
          <span className="grow" />
          <ModelPick model={draft.model ?? ""} setModel={(model) => api.post(draft.id, "model", { model }).catch(fail)} />
          {draft.working && <button type="button" className="send stop" aria-label="Stop Claude" title={waits ? "Stop Claude. The message waiting is not sent either." : "Stop Claude. What is done so far is kept."} onClick={() => api.post(draft.id, "stop").catch(fail)}><Square /></button>}
          {(!draft.working || text.trim()) && <button className="send" aria-label={draft.working ? "Do this next" : "Send"} title={draft.working ? "Do this next" : "Send"} disabled={!text.trim()}>{draft.working ? <ListPlus /> : <ArrowUp />}</button>}
        </div>
      </form>
    </section>
  );
}

const You = ({ m, remove, again }: { m: ChatItem; remove: () => void; again: () => void }) => (
  <div className={`you ${m.state}`}>
    {m.el && <small>{m.el.label}</small>}
    <p>{m.text}</p>
    {m.state === "queued" && <small>Up next, when this is done · <button onClick={remove}>Remove</button></small>}
    {m.state === "stopped" && <small>Not sent · <button onClick={again}>Send now</button> · <button onClick={remove}>Remove</button></small>}
  </div>
);

function Claude({ m, full, fail, retry }: { m: ChatItem; full: FullImage; fail: (e: unknown) => void; retry?: () => unknown }) {
  const { draft } = full, on = m.state === "working";
  const [all, setAll] = useState(false), [tried, setTried] = useState(false);
  const steps = m.steps ?? [];
  // While working, everything as it happens; once done, folded away.
  const shown = on || all ? gather(steps) : [];
  const before = parent(draft, m.version);
  const restore = (n: number) => api.post(draft.id, "restore", { n }).catch(fail);
  const t = Math.round((m.ms ?? 0) / 1000), took = t < 60 ? `${t}s` : `${Math.floor(t / 60)}m ${t % 60}s`;
  return (
    <div className="claude">
      {!on && steps.length > 0 && <button className="more" aria-expanded={all} onClick={() => setAll(!all)}>{t ? `Worked for ${took}` : `${steps.length} step${steps.length === 1 ? "" : "s"}`} <ChevronRight /></button>}
      {(shown.length > 0 || on) && (
        <ol className="steps" aria-live="polite">
          {shown.map((s) => s.note ? <li key={s.id} className="said"><p>{s.label}</p></li> : <li key={s.id} className={s.state}>{s.state === "ok" ? <Check /> : s.state === "failed" ? <Minus /> : <i />}<span>{s.label}</span>
            {s.live && <small className="now">{s.live}</small>}{s.thought && <Thought text={s.thought} />}{s.say.length > 0 && <ul className="found">{s.say.map((t) => <li key={t}>{t}</li>)}</ul>}
            {s.quote && <q>{s.quote}</q>}{s.pics.length > 0 && <div className="looks">{s.pics.map((p) => <a key={p} href={p} target="_blank" aria-label="Make the picture bigger or smaller" onClick={(e) => { e.preventDefault(); e.currentTarget.classList.toggle("big"); }}><img src={p} alt="" className={s.kind === "kit" ? "kit" : s.kind === "proof" ? "made" : ""} /></a>)}</div>}</li>)}
          {on && !steps.some((s) => s.state === "on") && !m.text && <li className="on"><i /><span>{steps.length ? "Thinking" : "Starting Claude"}</span></li>}
          {on && m.text && <li className="said"><p>{m.text}</p></li>}
          {on && <li className="timer"><Timer since={m.at} usual={m.usual} news={`${steps.length}${steps.at(-1)?.state}${steps.at(-1)?.live}${m.text.length}`} /></li>}
        </ol>
      )}
      {!on && m.text && <p>{m.text}</p>}
      {m.note && <p className="note">{m.note}</p>}
      {m.state === "error" && <div className={`err ${retry ? "" : "past"}`}><p>{m.error}</p>{retry && <button disabled={tried} onClick={() => { setTried(true); Promise.resolve(retry()).catch(() => setTried(false)); }}>Try again</button>}{m.detail && m.detail !== m.error && <details><summary>Details</summary><code>{m.detail}</code></details>}</div>}
      {m.state === "stopped" && <p className="note">Stopped{m.changes?.length ? ". The changes made so far are kept." : "."}</p>}
      {!!m.changes?.length && (
        <div className="card">
          <header><b>{m.changes.length} change{m.changes.length === 1 ? "" : "s"}</b><span>Version {m.version}</span><span className="grow" />
            {draft.current === m.version && before && !draft.working && <button onClick={() => restore(before.n)}>Undo</button>}
            {draft.current !== m.version && m.version && !draft.working && <button onClick={() => restore(m.version!)}>Restore</button>}
          </header>
          <ul>
            {m.changes.map((c, i) => (
              <li key={i}>
                <button disabled>
                  <span>{tidy(c.text)}</span>
                  {c.from && <del>{c.from}</del>}
                  {c.to && <ins>{c.to}</ins>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** What Claude thought: the start of it, all of it when pressed. */
function Thought({ text }: { text: string }) {
  const [all, setAll] = useState(false), words = text.replace(/\*\*|`/g, "").trim();
  return <button type="button" className={`thought ${all ? "all" : ""}`} aria-expanded={all} title={all ? "Show less" : "Show all of it"} onClick={() => setAll(!all)}>{words}</button>;
}

/** How long it has taken. After a silence it says that this is normal, and later that it may not be. */
function Timer({ since, usual, news }: { since: number; usual?: number; news: string }) {
  const [, tick] = useState(0), heard = useRef(Date.now());
  useEffect(() => { heard.current = Date.now(); }, [news]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.round((Date.now() - since) / 1000)), still = (Date.now() - heard.current) / 1000;
  return <small>{s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`}{still > 120 ? " · No news for a while. You can keep waiting, or stop and try again." : usual && s * 1000 < usual * 1.2 ? ` · usually done in about ${usual < 90_000 ? `${Math.max(10, Math.round(usual / 10_000) * 10)} s` : `${Math.round(usual / 60_000)} min`}` : still > 20 ? usual ? " · Still at it. This one takes longer than most." : " · Still at it. Bigger changes take a minute or two." : ""}</small>;
}
