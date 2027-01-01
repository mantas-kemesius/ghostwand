import { ArrowRight, Check, Copy, Link2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { IMAGES, api, type Brand, type Setup } from "./api";
import { Badge } from "./Brand";
import { TERMINAL } from "./os";

export type Import = { step: "open" | "more" | "pictures" | "facts"; pages?: number; accounts?: number; host?: string; title?: string; count?: number } | null;
const PLAN: Record<string, string> = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise" };

/** What Claude is reading right now. */
export function Reading({ progress: p }: { progress: Import }) {
  const at = ["open", "more", "pictures", "facts"].indexOf(p?.step ?? "open"), found = useRef(""), many = (n: number | undefined, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : "");
  if (p?.step === "open") found.current = "";
  if (p?.step === "more") found.current = [many(p.pages, "more page"), many(p.accounts, "account")].filter(Boolean).join(" and ");
  const steps = [`Opening ${p?.host ?? "the page"}`, found.current && `Reading ${found.current}`, "Collecting pictures and colors", "Working out who buys it and how to reach them"];
  return <ol className="steps">{steps.map((s, i) => s && i <= at && <li key={i} className={i < at ? "ok" : "on"}>{i < at ? <Check /> : <i />}<span>{s}</span></li>)}</ol>;
}

/** Paste a link, watch the product being filled in. */
export function FromLink({ progress, done, autoFocus, into }: { progress: Import; done: (b: Brand) => void; autoFocus?: boolean; into?: string }) {
  const [url, setUrl] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async () => {
    if (!url.trim() || busy) return;
    setBusy(true); setError("");
    try { done(await api.importLink(url, into)); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="from">
      <div className="url"><Link2 /><input autoFocus={autoFocus} aria-label="Link to your product" placeholder="yourproduct.com or an App Store link" spellCheck={false} value={url} disabled={busy} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(); } }} />
        <button type="button" className="go" disabled={!url.trim() || busy} onClick={go}>{busy ? "Reading…" : "Read it"}</button></div>
      {busy && <Reading progress={progress} />}
      {error && <p className="bad" role="alert">{error}</p>}
    </div>
  );
}

/** The first minute: Claude connected, a product, a first ad. Every step can be skipped. */
export function Welcome({ made, brands, progress, edit, close, start, example, fail }: { made: Brand | null; brands: Brand[]; progress: Import; edit: (b: Brand | null) => void; close: (b?: Brand) => void; start: (b: Brand, idea: string) => Promise<unknown>; example: () => void; fail: (e: unknown) => void }) {
  const [step, setStep] = useState(0), [setup, setSetup] = useState<Setup | null>(null), [id, setId] = useState(""), [copied, setCopied] = useState(false), [busy, setBusy] = useState(false);
  const look = useCallback(() => api.setup().then(setSetup, () => {}), []);
  useEffect(() => { look(); }, [look]);
  // Signing in happens in the terminal, so this notices by itself.
  useEffect(() => { if (step || !setup || (setup.signedIn && setup.ffmpeg !== false)) return; const t = setInterval(look, 3000); return () => clearInterval(t); }, [step, setup, look]);
  const brand = brands.find((b) => b.id === id), box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, [step]);
  useEffect(() => { if (made) { setId(made.id); setStep(2); } }, [made]);
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, fail);
  const begin = (idea: string) => { if (!brand || busy) return; setBusy(true); start(brand, idea).catch((e) => { fail(e); setBusy(false); }); };
  const command = "claude auth login";
  return (
    <main className="welcome">
      <div className="bar0" />
      <div className="in" ref={box} tabIndex={-1} key={step}>
        {step === 0 && <>
          <h1>Make {IMAGES ? "images and videos" : "videos"} by talking to Claude</h1>
          <p className="lead">Say what you want, watch it being made, and say what to change.</p>
          <div className="check">
            {!setup ? <><i className="spin" /><span><b>Looking for Claude Code</b></span></>
              : setup.signedIn ? <><Check /><span><b>Claude is connected</b><small>{setup.plan ? `Using your ${PLAN[setup.plan] ?? setup.plan} plan.` : "Using your own Claude Code."} Nothing extra to pay here.</small></span></>
              : setup.installed ? <><i className="wait1" /><span><b>Sign in to Claude Code</b><small>{TERMINAL}, paste this and follow the browser. This page notices by itself.</small></span><button className="cmd" onClick={() => copy(command)}>{command} {copied ? <Check /> : <Copy />}</button></>
              : <><i className="wait1" /><span><b>Install Claude Code first</b><small>Ghostwand uses your own Claude plan through it. This page notices when it is there.</small></span><a className="cmd" href="https://claude.com/product/claude-code" target="_blank" rel="noreferrer">Get Claude Code</a></>}
          </div>
          {setup?.ffmpeg === false && <div className="check"><i className="wait1" /><span><b>Videos will not work yet</b><small>A part of Ghostwand that reads and saves videos is missing. Installing the app again brings it back.</small></span></div>}
          <footer><button className="go" autoFocus disabled={!setup?.signedIn} onClick={() => setStep(1)}>Continue</button></footer>
        </>}
        {step === 1 && <>
          <h1>What are you promoting?</h1>
          <p className="lead">Paste a link. Claude reads the page once and takes the facts, colors and pictures from it.</p>
          <FromLink autoFocus progress={progress} done={(b) => { setId(b.id); setStep(2); }} />
          {brands.some((b) => b.id !== "no-product") && <div className="have1"><small>Already set up</small>{brands.filter((b) => b.id !== "no-product").map((b) => <button key={b.id} onClick={() => { setId(b.id); setStep(2); }}><Badge name={b.name} />{b.name}<ArrowRight /></button>)}</div>}
          <footer><button onClick={() => setStep(0)}>Back</button><button onClick={example}>Look at an example</button><button onClick={() => edit(null)}>Fill it in myself</button></footer>
        </>}
        {step === 2 && brand && <>
          <h1>Here’s {brand.name}</h1>
          <div className="card1">
            <p>{brand.about}</p>
            <div className="have">{brand.colors.map((c) => <i key={c} style={{ background: c }} title={c} />)}{brand.pictures.map((p) => <img key={p} src={`/brand/${brand.id}/${encodeURIComponent(p)}`} alt={p} title={p.replace(/\.\w+$/, "")} />)}</div>
            {brand.claims && <ul>{brand.claims.split("\n").slice(0, 3).map((c) => <li key={c}><Check />{c}</li>)}</ul>}
            <button onClick={() => edit(brand)}>Something wrong? Edit it</button>
          </div>
          {brand.ideas?.length ? <><h2>Pick a first {IMAGES ? "ad" : "video"}</h2><div className="ideas">{brand.ideas.map((t) => <button key={t} disabled={busy} onClick={() => begin(t)}>{t}<ArrowRight /></button>)}</div></> : null}
          <footer><button onClick={() => setStep(1)}>Back</button><button className={brand.ideas?.length ? "" : "go"} onClick={() => close(brand)}>{brand.ideas?.length ? "I have my own idea" : "Start"}</button></footer>
        </>}
      </div>
      <div className="dots">{[0, 1, 2].map((n) => <i key={n} className={n === step ? "on" : ""} />)}{step < 2 && <button onClick={() => close()}>Skip</button>}</div>
    </main>
  );
}
