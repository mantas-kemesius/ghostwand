import { Plus, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { api, type Brand } from "./api";
import { Drawing, drawingName } from "./Drawing";
import { Object3D, objectName } from "./Object3D";
import { FromLink, type Import } from "./Welcome";

const HUES = [264, 162, 300, 45, 200, 15, 95];
/** T3 Code's project badge: two letters in a colour that stays the same for a product. */
export function Badge({ name }: { name: string }) {
  const w = name.split(/(?=[A-Z][a-z])|[\s-]+/).filter(Boolean), letters = (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase();
  const h = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  return <span className="badge" style={{ "--h": h } as React.CSSProperties} aria-hidden>{letters}</span>;
}

const FIELDS = [
  ["about", "What it is", "One or two sentences Claude can rely on.", 3],
  ["audience", "Who it is for", "Who buys it, when they need it, and what they do instead.", 3],
  ["plan", "How to promote it", "What gets people to buy, and what gets them to follow you.", 8],
  ["claims", "What ads may say", "One fact per line. Claude uses only these.", 5],
  ["avoid", "What ads must not say", "Promises, words or topics to stay away from.", 4],
  ["style", "Look and feel", "For example: calm, dark background, big friendly type.", 3],
  ["accounts", "Your accounts", "Instagram, TikTok, YouTube and so on, one link per line.", 2],
] as const;

/** Everything Claude knows about a product when it makes ads for it. */
export function BrandSheet({ brand, manual, added, progress, close, saved, fail }: { manual?: boolean; added: (b: Brand) => void; brand: Brand | null; progress: Import; close: () => void; saved: (b: Brand) => void; fail: (e: unknown) => void }) {
  const [b, set] = useState<Partial<Brand>>(brand ?? { name: "", colors: ["#111111", "#ffffff"], pictures: [], models: [], drawings: [] });
  const [busy, setBusy] = useState(false), [asking, setAsking] = useState(false);
  // Saved once by itself so a picture had somewhere to go. Closing without saving takes it away again.
  const early = useRef(""), base = useRef(b), dirty = ["name", ...FIELDS.map((f) => f[0]), "colors"].some((k) => String((b as any)[k] ?? "") !== String((base.current as any)[k] ?? "")) || !!early.current;
  const leave = () => (dirty ? setAsking(true) : ref.current?.close());
  const drop = () => { if (early.current) api.noBrand(early.current).catch(fail); ref.current?.close(); };
  const ref = useRef<HTMLDialogElement>(null), pick = useRef<HTMLInputElement>(null), pickAd = useRef<HTMLInputElement>(null), pick3d = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const save = async () => { const r = await api.brand(b.id ?? "", b); set((x) => ({ ...x, id: r.id, pictures: r.pictures, models: r.models, drawings: r.drawings, inspiration: r.inspiration })); saved(r); return r; };
  const add = async (files: File[], ad = false) => {
    if (!files.length) return;
    setBusy(true);
    try { const fresh = !b.id; let r = fresh ? await save() : (b as Brand); if (fresh) early.current = r.id; for (const f of files) r = await api.picture(r.id, f, ad); set((x) => ({ ...x, pictures: r.pictures, models: r.models, inspiration: r.inspiration })); saved(r); } catch (e) { fail(e); }
    setBusy(false);
  };
  return (
    <dialog className="sheet" ref={ref} onClose={close} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); if (asking) setAsking(false); else leave(); }} onMouseDown={(e) => { if (e.target === ref.current) leave(); }}>
      <form onSubmit={(e) => { e.preventDefault(); save().then((r) => { early.current = ""; if (!brand) added(r); ref.current?.close(); }, fail); }}>
        <header><h2>{brand ? brand.name : "New product"}</h2><button type="button" aria-label="Close" onClick={leave}><X /></button></header>
        <div className="body">
          {!b.id && !manual && <div className="f">Start from a link<small>Claude fills in the rest. You can change anything after.</small><FromLink autoFocus progress={progress} done={(r) => { base.current = r; set(r); saved(r); added(r); }} /></div>}
          {!!brand && brand.id !== "no-product" && !b.plan && <div className="f">Let Claude find the rest<small>It reads your website and accounts, works out who buys and how to reach them, and fills in what is empty. What you wrote stays.</small><FromLink into={brand.id} progress={progress} done={(r) => { base.current = r; set(r); saved(r); }} /></div>}
          <label>Name<small>Needed. Your product, your shop, or you.</small><input required autoFocus={manual} maxLength={60} value={b.name ?? ""} onChange={(e) => set({ ...b, name: e.target.value })} /></label>
          {FIELDS.map(([k, label, hint, rows]) => <label key={k}>{label}<small>{hint}</small><textarea rows={rows} value={b[k] ?? ""} onChange={(e) => set({ ...b, [k]: e.target.value })} /></label>)}
          <div className="f">Colors<div className="colors">
            {(b.colors ?? []).map((c, i) => <span key={i}><input type="color" aria-label={`Color ${i + 1}`} value={c} onChange={(e) => set({ ...b, colors: b.colors!.map((x, k) => (k === i ? e.target.value : x)) })} /><button type="button" aria-label={`Remove color ${i + 1}`} onClick={() => set({ ...b, colors: b.colors!.filter((_, k) => k !== i) })}><X /></button></span>)}
            {(b.colors?.length ?? 0) < 8 && <button type="button" className="plus" aria-label="Add a color" onClick={() => set({ ...b, colors: [...(b.colors ?? []), "#888888"] })}><Plus /></button>}
          </div></div>
          <div className="f">Inspiration<small>Screenshots, photos and logos. They show Claude how things can look, and it draws its own. Ask for one by name to have the real picture in a design.</small><div className="pics">
            {(b.pictures ?? []).map((p) => <figure key={p}><img src={`/brand/${b.id}/${encodeURIComponent(p)}`} alt="" loading="lazy" /><figcaption>{p.replace(/\.\w+$/, "")}</figcaption><button type="button" aria-label={`Remove ${p}`} onClick={() => { if (confirm(`Remove “${p}” from ${b.name}? Ads that use it will lose the picture.`)) api.noPicture(b.id!, p).then((r) => { set((x) => ({ ...x, pictures: r.pictures })); saved(r); }, fail); }}><X /></button></figure>)}
            <button type="button" className="plus" disabled={busy || !b.name?.trim()} title={b.name?.trim() ? undefined : "Give the product a name first"} onClick={() => pick.current?.click()}><Plus />{busy ? "Adding…" : "Add"}</button>
            <input ref={pick} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
          </div></div>
          {!!b.drawings?.length && <div className="f">Saved drawings<small>Made by Claude and saved from a design. Claude uses them again when they fit.</small><div className="pics">
            {b.drawings.map((p) => <figure key={p}><Drawing src={`/brand/${b.id}/${p}`} /><figcaption>{drawingName(p)}</figcaption><button type="button" aria-label={`Remove ${p}`} onClick={() => { if (confirm(`Remove the drawing “${drawingName(p)}” from ${b.name}? Designs that already have it keep it.`)) api.noPicture(b.id!, p).then((r) => { set((x) => ({ ...x, drawings: r.drawings })); saved(r); }, fail); }}><X /></button></figure>)}
          </div></div>}
          <div className="f">3D objects<small>Built by Claude and saved from a design, or your own .glb files, which Claude uses only when you ask.</small><div className="pics">
            {(b.models ?? []).map((p) => <figure key={p}><Object3D src={`/brand/${b.id}/${p}`} /><figcaption>{objectName(p)}</figcaption><button type="button" aria-label={`Remove ${p}`} onClick={() => { if (confirm(`Remove the 3D object “${objectName(p)}” from ${b.name}? Designs that use it will lose it.`)) api.noPicture(b.id!, p).then((r) => { set((x) => ({ ...x, models: r.models })); saved(r); }, fail); }}><X /></button></figure>)}
            <button type="button" className="plus" disabled={busy || !b.name?.trim()} title={b.name?.trim() ? undefined : "Give the product a name first"} onClick={() => pick3d.current?.click()}><Plus />{busy ? "Adding…" : "Add"}</button>
            <input ref={pick3d} type="file" hidden multiple accept=".glb" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} />
          </div></div>
          <div className="f">Ads you admire<small>Screenshots of ads by anyone. Claude learns from the layout and mood, and never copies or shows them.</small><div className="pics">
            {(b.inspiration ?? []).map((p) => <figure key={p}><img src={`/brand/${b.id}/inspiration/${encodeURIComponent(p)}`} alt={p} loading="lazy" /><button type="button" aria-label={`Remove ${p}`} onClick={() => api.noPicture(b.id!, p, true).then((r) => { set((x) => ({ ...x, inspiration: r.inspiration })); saved(r); }, fail)}><X /></button></figure>)}
            <button type="button" className="plus" disabled={busy || !b.name?.trim()} title={b.name?.trim() ? undefined : "Give the product a name first"} onClick={() => pickAd.current?.click()}><Plus />{busy ? "Adding…" : "Add"}</button>
            <input ref={pickAd} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={(e) => { add([...(e.target.files ?? [])], true); e.target.value = ""; }} />
          </div></div>
          {!!b.taste?.length && <div className="f">Your taste<small>From your thumbs up and down. Remove one and Claude forgets it.</small><ul className="taste">
            {[...b.taste].reverse().map((t) => <li key={t.key}>{t.like ? <ThumbsUp /> : <ThumbsDown />}<span>{t.headline || "A design"}</span><em>{t.why}</em><button type="button" aria-label="Forget" onClick={() => api.forget(b.id!, t.key).then((r) => { set((x) => ({ ...x, taste: r.taste })); saved(r); }, fail)}><X /></button></li>)}
          </ul></div>}
        </div>
        <footer>{asking ? <><b>Close without saving?</b><span className="grow" /><button type="button" onClick={drop}>Don’t save</button><button type="button" className="go" autoFocus onClick={() => setAsking(false)}>Keep editing</button></> : <>{brand && <button type="button" className="bad" onClick={() => { if (confirm(`Delete ${brand.name}, with its pictures and facts? This can’t be undone.`)) api.noBrand(brand.id).then(() => ref.current?.close(), fail); }}>Delete product</button>}<span className="grow" />{!b.name?.trim() && <small>Give it a name first</small>}<button type="button" onClick={leave}>Cancel</button><button className="go" disabled={!b.name?.trim()}>Save product</button></>}</footer>
      </form>
    </dialog>
  );
}
