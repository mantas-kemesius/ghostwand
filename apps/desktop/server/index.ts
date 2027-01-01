import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";

import { diffImage } from "../shared/diff-image.ts";
import { SIZES } from "../shared/sizes.ts";
import { doing } from "../shared/steps.ts";
import * as brands from "./brands.ts";
import * as claude from "./claude.ts";
import { APP, DATA, PORT, need, pkgDir } from "./config.ts";
import { importLink } from "./link.ts";
import { shrink } from "./media.ts";
import { record } from "./usage.ts";
import * as taste from "./taste.ts";
import * as shots from "./shots.ts";
import * as sound from "./sound.ts";
import * as store from "./store.ts";
import { show } from "./system.ts";
import * as tools from "./tools.ts";
import * as voice from "./voice.ts";
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Change } from "../shared/change.ts";
import type { ImageDoc } from "../shared/diff-image.ts";
import type { Step } from "../shared/steps.ts";
import type { Brand, ChatItem, FullImage, Job, Limits, Meta, Size, Update, Version } from "../shared/types.ts";

/** A step while it is made: with the picture it looks at, and since when. */
type Seen = Step & { sheet?: string; at?: number };
type Mind = Seen;
type Working = Omit<ChatItem, "steps"> & { steps: Seen[] };
type Running = { queue: ChatItem[]; run: ReturnType<typeof claude.turn> | null; item?: Working };

let theme = process.env.GHOSTWAND_THEME ?? "system";

// The welcome is for a first start: not for someone who already has projects, and once only.
const WELCOMED = join(DATA, ".welcomed");
let welcome = !existsSync(WELCOMED) && !store.list().length, importing = false;

// ---- The page ----
const DEV = !!process.env.GHOSTWAND_DEV;
const esbuild = need("esbuild");
const ctx = await esbuild.context({
  entryPoints: [join(APP, "web/main.tsx")], outdir: join(DATA, ".web"), bundle: true, format: "esm", sourcemap: true, jsx: "automatic",
  loader: { ".woff2": "file", ".woff": "file" }, define: { "process.env.NODE_ENV": DEV ? '"development"' : '"production"' }, logLevel: "warning",
  nodePaths: [join(APP, "node_modules")], alias: { react: pkgDir("react"), "react-dom": pkgDir("react-dom") },
});
// The 3D drawing on its own, for the hidden window that takes the pictures and films.
const scene = () => esbuild.build({ entryPoints: [join(APP, "web/scene.ts")], outfile: join(DATA, ".web/scene.js"), bundle: true, format: "iife", globalName: "Scene3D", minify: true, logLevel: "warning", nodePaths: [join(APP, "node_modules")] });
await scene().catch((e: unknown) => { if (!DEV) throw e; });
await ctx.rebuild().catch((e: unknown) => { if (!DEV) throw e; });
if (!DEV) await ctx.dispose();
else {
  // While developing: a saved style is swapped in place, saved code rebuilds in milliseconds and reloads the page where it was.
  let timer: NodeJS.Timeout | undefined;
  watch(join(APP, "web"), { recursive: true }, (_, f) => {
    if (f === "style.css") return send({ type: "dev", what: "style" });
    if (!/\.(tsx?|css|html)$/.test(f ?? "")) return;
    clearTimeout(timer);
    // The app's own window is reloaded from outside, so it comes back even when the page before it had crashed.
    timer = setTimeout(() => Promise.all([ctx.rebuild(), /^(scene|ink|surface)\./.test(f ?? "") && scene()]).then(() => { if (process.send) process.send({ type: "reload" }); else send({ type: "dev", what: "page" }); }, (e) => send({ type: "dev", what: "error", error: e.errors?.[0] ? `${e.errors[0].location?.file ?? ""}:${e.errors[0].location?.line ?? ""} ${e.errors[0].text}` : String(e.message) })), 60);
  });
}

// ---- Live updates ----
const clients: Set<ServerResponse> = new Set();
const send = (m: object) => { const s = `data: ${JSON.stringify(m)}\n\n`; for (const c of clients) c.write(s); };
let limits: Limits | null = null;
const live: Map<string, Running> = new Map(); // id → { run, queue }
const view = (m: Meta) => ({ ...m, exports: store.exported(m), marks: store.marks(m), working: live.has(m.id), doing: doing(live.get(m.id)?.item) });
const looked: Set<string> = new Set(); // projects whose designs were pictured since the start
/** Pictures a design for Claude and looks for mistakes in it. Only Claude hears of them: they are its to fix, not the user's. */
function inspect(id: string, option: string, sizes: Size[]) {
  looked.add(id);
  return shots.sheet(id, option, sizes).catch((e) => console.error("preview:", e.message));
}
const inspectAll = (id: string, d: ImageDoc, only?: (string | undefined)[]) => { for (const o of d.options) if (!only || only.includes(o.name)) inspect(id, o.name, d.sizes); };
/** A newer version of the app, when desktop/update.ts has one. It is put in place only when nothing is running. */
const update: { found: Update | null; timer: NodeJS.Timeout | undefined } = { found: null, timer: undefined };
function installIdle() { if (update.found?.state === "ready" && (live.size || filming || importing)) return; clearInterval(update.timer); process.send?.({ type: "install" }); }
process.on("message", (m: any) => { if (m.type === "update") { update.found = m.update; send({ type: "update", update: m.update }); } });
const sendMeta = (id: string) => send({ type: "draft", draft: view(store.meta(id)) });

/** A change made by the user or the app itself: saved, kept as a version, shown. */
function change(id: string, file: ImageDoc, label?: string) {
  const c = store.checkImage({ ...file, brand: store.meta(id).brand });
  if (!c.reel) throw Object.assign(new Error(c.error), { status: 400 });
  const changes: Change[] = diffImage(store.reel(id), c.reel);
  if (!changes.length) return;
  if (store.meta(id).settled) store.setMeta(id, { settled: false });
  store.setReel(id, c.reel);
  store.snapshot(id, label ?? changes.map((x) => x.text).join(" · "), "you");
  send({ type: "file", id, file: c.reel, changes, mine: true });
  inspectAll(id, c.reel, changes.map((x) => x.option));
  sendMeta(id);
}

// A turn cut off by closing the app is not still running.
for (const m of store.list()) {
  const items = store.chat(m.id);
  if (!items.some((i) => i.state === "working" || i.state === "queued")) continue;
  // What Claude had saved by then becomes a version, so it can be undone like any other.
  let version: number | null = null, changes: Change[] = [];
  try { changes = diffImage(store.version(m.id, m.current), store.reel(m.id)); if (changes.length) version = store.snapshot(m.id, items.findLast((i) => i.role === "you" && i.state === "sent")?.text ?? "Recovered", "claude").current; } catch (e) { console.error(e.message); }
  store.setChat(m.id, items.map((i) => (i.state === "working" ? { ...i, state: "stopped", version, changes } : i.state === "queued" ? { ...i, state: "stopped" } : i)));
}

const uid = () => Math.random().toString(36).slice(2, 10);
function putItem(id: string, item: ChatItem) {
  const items = store.chat(id), k = items.findIndex((i) => i.id === item.id);
  if (k < 0) items.push(item); else items[k] = item;
  store.setChat(id, items);
  send({ type: "chat", id, item });
}

/** Takes a message back that Claude has not started on. */
function takeBack(id: string, mid: string) {
  const item = store.chat(id).find((i) => i.id === mid);
  if (item?.role !== "you" || !["queued", "stopped"].includes(item.state)) throw Object.assign(new Error("Claude has already started on that message"), { status: 409 });
  const q = live.get(id)?.queue, k = q?.findIndex((x) => x.id === mid) ?? -1;
  if (q && k >= 0) q.splice(k, 1);
  store.setChat(id, store.chat(id).filter((i) => i.id !== mid));
  send({ type: "chat-gone", id, item: mid });
}

/** Going back needs no thinking, so it does not wait for Claude: “undo” and “redo” typed in the chat happen at once. */
function step(id: string, text: string) {
  const m = store.meta(id), way = /^(undo|redo)( (that|it|this|the last (change|one)))?[.!]?$/i.exec(text)?.[1].toLowerCase();
  if (!way || live.has(id)) return false;
  const from = (v?: Version) => v && (v.from ?? m.versions[m.versions.indexOf(v) - 1]?.n), n = way === "undo" ? from(m.versions.find((v) => v.n === m.current)) : m.versions.findLast((v) => from(v) === m.current)?.n;
  putItem(id, { id: uid(), role: "you", text, at: Date.now(), state: "sent" });
  if (n !== undefined && m.versions.some((v) => v.n === n)) restore(id, n);
  putItem(id, { id: uid(), role: "claude", text: n ? `Done. This is version ${n}.` : `There is nothing to ${way}.`, state: "done", at: Date.now() });
  return true;
}
function restore(id: string, n: number | string) {
  const file = store.version(id, n), changes: Change[] = diffImage(store.reel(id), file);
  store.setReel(id, file);
  store.setMeta(id, { current: Number(n), updatedAt: Date.now() });
  send({ type: "file", id, file, changes, mine: true });
  inspectAll(id, file, changes.map((x) => x.option));
  sendMeta(id);
}
function message(id: string, { text: said, el = null, model }: { text?: unknown; el?: any; model?: string }) {
  const text = String(said ?? "").trim();
  if (!text) throw Object.assign(new Error("Write a message first"), { status: 400 });
  if (step(id, text)) return;
  if (model !== undefined && claude.MODELS.includes(model)) store.setMeta(id, { model });
  const now = live.get(id);
  const you: ChatItem = { id: uid(), role: "you", text, el: el && { option: String(el.option), label: String(el.label).slice(0, 40), text: String(el.text ?? "").slice(0, 200), html: String(el.html ?? "").slice(0, 600) }, at: Date.now(), state: now ? "queued" : "sent" };
  putItem(id, you);
  if (store.meta(id).settled) { store.setMeta(id, { settled: false }); sendMeta(id); }
  if (now) now.queue.push(you);
  else work(id, you).catch((e: unknown) => { console.error(e); live.delete(id); sendMeta(id); });
}

/** What a step looked at, so the user can see it too: a picture, or the words that were said. */
function seen(id: string, brand: string, path: string): Partial<Seen> {
  const f = path.split("/").at(-1) ?? "";
  const proof = /\/preview\/option-(\d+)(-motion)?\.(png|txt)$/.exec(path);
  if (proof) return { kind: "proof", design: Number(proof[1]), ...(proof[3] === "png" && { sheet: f }) };
  if (brand && path.includes(`/.brands/${brand}/`) && brands.PIC.test(f)) return { kind: "kit", pic: `/brand/${brand}/${path.includes("/inspiration/") ? "inspiration/" : ""}${encodeURIComponent(f)}` };
  return {};
}
/** What Claude saw while checking, kept so the user sees the same: pictures from a close look, or the overview of a design. */
async function keepSeen(id: string, s: Seen, data: string[], push: () => void) {
  const dir = join(store.dir(id), "preview"), base = `seen-${s.id.replace(/\W/g, "").slice(-20)}`, url = (f: string) => `/drafts/${id}/preview/${f}`;
  try {
    mkdirSync(dir, { recursive: true });
    if (data.length) s.pics = data.slice(0, 12).map((d, i) => { const f = `${base}-${i}.jpg`; writeFileSync(join(dir, f), Buffer.from(d, "base64")); return url(f); });
    else { await shrink(join(dir, s.sheet ?? ""), join(dir, `${base}.jpg`), 1400); s.pics = [url(`${base}.jpg`)]; }
    push();
  } catch { /* only a picture to look at: the work goes on without it */ }
}

/** How long Claude took for similar work here before: the middle of the last few. Nothing until there are two. */
function usual(id: string) {
  const m = store.meta(id), turns = (x: string) => { try { return store.chat(x).filter((c) => c.role === "claude" && c.state === "done" && c.ms); } catch { return []; } }, first = !turns(id).length;
  const l = store.list().filter((x) => x.kind === m.kind && !!x.video === !!m.video ).flatMap((x) => (first ? turns(x.id).slice(0, 1) : turns(x.id).slice(1))).sort((a, b) => b.at - a.at).slice(0, 9).map((c) => c.ms ?? 0).sort((a, b) => a - b);
  return l.length > 1 ? l[l.length >> 1] : undefined;
}
async function work(id: string, you: ChatItem): Promise<void> {
  const job: Running = { queue: live.get(id)?.queue ?? [], run: null };
  live.set(id, job);
  if (you.state === "queued") putItem(id, { ...you, state: "sent" });
  const before = store.reel(id), m = store.meta(id);
  let good = before; // the last usable version of the file: what the user sees
  const item: Working = { id: uid(), role: "claude", text: "", steps: [], state: "working", at: Date.now(), usual: usual(id) };
  job.item = item;
  putItem(id, item);
  sendMeta(id);
  let queued = false;
  // Text arrives in tiny pieces; the page needs only a few updates a second.
  let mind: Mind | null = null, thoughts = 0; // the thinking that goes on now
  const note = (sid: string) => { if (item.text.trim()) { item.steps.push({ id: `${sid}-note`, note: true, label: item.text.trim(), state: "ok" }); item.text = ""; } };
  const push = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; if (item.state === "working") send({ type: "chat", id, item }); }, 80); };
  const look = (): { changes: Change[]; error?: undefined } | { error: string; changes?: undefined } => {
    const c = store.look(id);
    if (!c.reel) return { error: c.error };
    const changes: Change[] = diffImage(good, c.reel);
    if (changes.length) {
      good = c.reel;
      send({ type: "file", id, file: good, changes });
      for (const o of new Set(changes.map((x) => x.option))) if (o) inspect(id, o, good.sizes);
    }
    return { changes };
  };

  // "2 of 3" only when a number was asked for.
  const asked = !before.options.length ? Number(/^Design (\d)/.exec(you.text)?.[1] ?? 0) : 0;
  const count = (l: string) => (asked > 1 ? l.replace(/^Drawing design (\d+)$/, (x, n) => (Number(n) <= asked ? `${x} of ${asked}` : x)) : l);
  const notes: string[] = [];
  const el = you.el;
  if (el) {
    const k = before.options.findIndex((o) => o.name === el.option);
    if (k >= 0) notes.push(el.html ? `The user selected this in design/${el.option}.html, and means it unless they say otherwise: ${el.html}` : `The user is looking at option ${k + 1}, design/${el.option}.html.`);
  }
  const listed = before.options.map((o, i) => `option ${i + 1} = design/${o.name}.html`).join(", ");
  notes.push(listed ? `Now: ${listed}. A new option goes in the next unused number.` : "There are no options yet.");
  if (m.session && m.current !== m.seen) notes.push("The user changed the designs themselves since your last turn. Read a file again before you edit it.");
  const prompt = (notes.length ? `[${notes.join(" ")}]\n\n` : "") + you.text;

  const about = { id, item: item.id, kind: m.video ? "video" : "image" }; let what = "message";
  const kit = tools.start(id, before, about);
  const ask = (prompt: string) => claude.turn({ id, prompt, tools: kit.url, session: store.meta(id).session, past: store.meta(id).spent, model: m.model, image: { dir: brands.dir(before.brand), brand: brands.get(before.brand), sizes: before.sizes.map((z) => SIZES[z]), taste: taste.brief(before.brand), voice: voice.ready(), video: m.video, logo: brands.wordmark(before.brand) }, on: {
    session: (session) => store.setMeta(id, { session }),
    spent: ({ row, past }) => { record({ ...about, what }, row); what = "again"; if (past && store.has(id)) store.setMeta(id, { spent: past }); },
    limits: (l) => { limits = l; send({ type: "limits", limits }); },
    text: (t) => { item.text = t; push(); },
    sketch: (s) => send({ type: "sketch", id, ...s }),
    step: (sid, raw, early, edit, path: string = "") => {
      const label = count(raw);
      const s = item.steps.find((x) => x.id === sid), more: Partial<Seen> = early ? {} : seen(id, m.brand, path);
      // What Claude said on the way stays, in its place between the steps.
      if (!s) note(sid);
      if (s) Object.assign(s, { label }, more);
      else { item.steps.push({ id: sid, label, state: "on", edit, ...more }); if (!early) item.text = ""; }
      push();
    },
    stepAt: (sid, at) => { const s = item.steps.find((x) => x.id === sid); if (s) { s.moments = at; push(); } },
    stepLive: (sid, live) => { const s = item.steps.find((x) => x.id === sid); if (s && s.live !== live) { s.live = live; push(); } },
    // Thoughts arrive all at once when the thinking ends. Until then there is only a count, which shows that it goes on.
    thinking: ({ start, tokens, text }) => {
      if (start) { note(`thought-${thoughts}`); mind = { id: `thought-${thoughts++}`, kind: "thought", label: "Thinking", state: "on", at: Date.now() }; item.steps.push(mind); }
      if (!mind) return;
      if (tokens) mind.live = `${tokens.toLocaleString("en-US")} tokens so far. You can read it when the thought is finished.`;
      if (text) mind.thought = ((mind.thought ?? "") + text).slice(0, 6000);
      push();
    },
    thought: () => {
      const s = mind; mind = null;
      if (!s) return;
      const took = Math.round((Date.now() - (s.at ?? 0)) / 1000);
      delete s.live; delete s.at;
      if (!s.thought?.trim() && took < 3) item.steps.splice(item.steps.indexOf(s), 1);
      else if (took < 3) Object.assign(s, { state: "ok", kind: undefined, note: true, label: s.thought?.trim(), thought: undefined }); // too short to be a thought: this is Claude talking
      else Object.assign(s, { state: "ok", label: `Thought for ${took < 60 ? `${Math.max(1, took)} s` : `${Math.floor(took / 60)} min ${took % 60} s`}` });
      push();
    },
    stepDone: (sid, ok, { say = [], pics = [] } = {}) => {
      const s = item.steps.find((x) => x.id === sid);
      if (!s) return;
      s.state = ok ? "ok" : "failed";
      delete s.live;
      if (say.length) s.say = say;
      if (ok && (pics.length || s.sheet)) keepSeen(id, s, pics, push);
      if (ok && s.edit) {
        const { changes } = look();
        if (!changes) { s.state = "failed"; s.label = "Correcting a slip"; }
        else if (changes.length === 1 && changes[0].option) { s.label = changes[0].text; s.design = good.options.findIndex((o) => o.name === changes[0].option) + 1; s.did = changes[0].did; s.fresh = changes[0].kind === "added"; }
        else if (changes.length) s.label = changes.slice(0, 2).map((c) => c.text).join(" · ") + (changes.length > 2 ? ` · ${changes.length - 2} more` : "");
      }
      push();
    },
  } });
  const go = (prompt: string) => (job.run = ask(prompt)).done;
  let r = await go(prompt);
  // Quality is the app's job, not a setting: a new design goes back until a critic who never saw it is content.
  for (let k = 0; r.ok && k < 8; k++) {
    await kit.settled(); // the check of the last change
    const more = kit.unfinished();
    if (!more) break;
    item.text = ""; push();
    r = await go(more);
  }
  if (!look().error) { const l = kit.best(); if (l.length) { store.setReel(id, { ...good, options: good.options.map((o) => l.find((x) => x.name === o.name) ?? o) }); look(); } }
  if (r.ok) { await kit.settled(); r.note ??= kit.left() || undefined; }
  kit.end();

  try {
    if (look().error) { store.setReel(id, good); r.note = "The last edit left it broken, so I kept the version before it."; }
    const changes: Change[] = diffImage(before, good);
    let version: number | null = null;
    if (changes.length) version = store.snapshot(id, you.text, "claude").current;
    store.setMeta(id, { seen: store.meta(id).current, ...(good.title && good.title !== before.title && { title: good.title }) });
    for (const s of item.steps) { if (s.state === "on") s.state = "failed"; delete s.live; }
    Object.assign(item, { state: r.ok ? "done" : r.stopped ? "stopped" : "error", text: r.ok ? r.text : item.text, error: r.error, why: r.kind, detail: r.detail, note: r.note, changes, version, ms: Date.now() - item.at });
  } catch (e) {
    Object.assign(item, { state: "error", why: "other", error: "Something went wrong while saving this. Your earlier versions are safe.", detail: String(e.message ?? e) });
  }
  putItem(id, item);
  // Stays until the user has looked, also after a restart. Someone who pressed Stop knows.
  store.setMeta(id, { news: item.state === "stopped" ? "" : item.state === "done" ? "done" : r.kind === "limit" ? "limit" : "error" });
  const next = job.queue.shift();
  if (next) return work(id, next).catch(console.error);
  live.delete(id);
  sendMeta(id);
}

let filming = false;
const idle = (id: string) => { if (live.has(id)) throw Object.assign(new Error("Claude is working on this one. Wait for it, or press Stop."), { status: 409 }); };
const full = (id: string): FullImage => ({ draft: view(store.meta(id)), file: store.reel(id), chat: store.chat(id).map((i) => { const now = live.get(id)?.item; return now && i.id === now.id && i.state === "working" ? now : i; }), brand: (() => { try { return brands.get(store.meta(id).brand); } catch { return null; } })() });
const jobSend = (id: string, kind: Job["kind"], patch: Omit<Job, "kind">) => send({ type: "job", id, job: { kind, ...patch } });

/** The product asked for. With none, the stand-in for "No product". */
const product = (id: unknown) => (id ? brands.get(String(id)) : tell(brands.none()));
const tell = (brand: Brand) => { send({ type: "brand", brand }); return brand; };

async function api(method: string, parts: string[], body: any) {
  const [what, id, action] = parts;
  if (what === "state") return { drafts: store.list().map(view), limits, job: filming, brands: brands.list(), theme, welcome, studio: voice.ready(), dev: DEV, update: update.found };
  if (what === "setup") return claude.setup();
  if (what === "update") { clearInterval(update.timer); if (body.on === true && update.found) { installIdle(); update.timer = setInterval(installIdle, 1000); } return {}; }
  if (what === "welcomed") { welcome = false; writeFileSync(WELCOMED, ""); return {}; }
  if (what === "theme") {
    if (!["system", "light", "dark"].includes(body.theme)) throw Object.assign(new Error("Unknown theme"), { status: 400 });
    theme = body.theme;
    process.send?.({ type: "theme", theme });
    return {};
  }
  if (what === "voice") { await voice.setKey(body.key); return { studio: voice.ready() }; }
  if (what === "brands") {
    if (id === "import") {
      if (importing) throw Object.assign(new Error("Already reading a link. Wait for it to finish."), { status: 409 });
      importing = true;
      try { return tell(await importLink(body.url, (progress) => send({ type: "import", progress }), String(body.id ?? ""))); } finally { importing = false; }
    }
    if (method === "DELETE" && action === "taste") { taste.forget(id, parts[3] ?? ""); return tell(brands.get(id)); }
    if (method === "DELETE" && !action) {
      const used = store.list().filter((m) => m.brand === id).length;
      if (used) throw Object.assign(new Error(`${used === 1 ? "A project uses" : `${used} projects use`} this product. Delete ${used === 1 ? "it" : "them"} first.`), { status: 409 });
      brands.remove(id); send({ type: "brand-gone", id }); return {};
    }
    if (method === "DELETE") return tell(brands.removePicture(id, parts[3] ?? action, action === "inspiration" && !!parts[3]));
    if (action === "object") return tell(brands.addObject(id, body.name, body.object));
    if (action === "drawing") return tell(brands.addDrawing(id, body.name, body.html));
    if (action === "picture") return tell(brands.addPicture(id, String(body.name ?? ""), Buffer.from(String(body.data ?? ""), "base64"), body.inspiration === true));
    return tell(brands.save(id, body));
  }
  if (what !== "drafts") throw Object.assign(new Error("Not found"), { status: 404 });
  if (!id && body.kind === "example") {
    const m = store.createImage(product("").id, "Example: water your plants", true), from = join(APP, "server/example");
    store.setReel(m.id, { ...store.reel(m.id), options: [{ name: "option-1", html: readFileSync(join(from, "option-1.html"), "utf8") }] });
    const { current, versions } = store.snapshot(m.id, "Example", "claude");
    store.setMeta(m.id, { versions: versions.filter((v) => v.n === current).map((v) => ({ ...v, from: undefined })) }); // nothing before it to undo into
    store.setChat(m.id, [{ id: uid(), role: "claude", state: "done", at: Date.now(), text: "This is an example to play with.\n\nTell me what you want different, like “make the background dark blue”. Click a scene, or something in the picture, first to talk about just that. Undo is at the top, so nothing can break." }]);
    sendMeta(m.id);
    return { id: m.id };
  }
  if (!id && body.kind === "image") {
    body.brand = product(body.brand).id;
    const m = store.createImage(body.brand, String(body.title ?? "").trim().slice(0, 80), body.video === true);
    sendMeta(m.id);
    if (body.idea?.trim()) message(m.id, { text: body.idea, model: body.model });
    return { id: m.id };
  }
  if (!id) throw Object.assign(new Error("Unknown kind of project"), { status: 400 });
  store.meta(id);
  if (method === "GET") {
    if (action === "versions") return store.version(id, parts[3]);
    const f = full(id);
    if (!looked.has(id) && !live.has(id)) { looked.add(id); inspectAll(id, f.file); }
    return f;
  }
  if (method === "DELETE") { idle(id); if (filming) throw Object.assign(new Error("Wait for the export to finish"), { status: 409 }); store.remove(id); send({ type: "removed", id }); return {}; }
  switch (action) {
    case "message": message(id, body); return {};
    case "unsend": takeBack(id, body.item); return {};
    case "looked": if (store.meta(id).news) { store.setMeta(id, { news: "" }); sendMeta(id); } return {};
    case "rename": { const title = String(body.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80); if (!title) throw Object.assign(new Error("Give it a name"), { status: 400 }); store.setMeta(id, { title }); sendMeta(id); return {}; }
    case "model": if (claude.MODELS.includes(body.model)) store.setMeta(id, { model: body.model }); sendMeta(id); return {};
    case "settle": store.setMeta(id, { settled: body.on === true }); sendMeta(id); return {};
    case "rate": taste.rate(id, body.option, typeof body.like === "boolean" ? body.like : null, body.why); sendMeta(id); tell(brands.get(store.meta(id).brand)); return {};
    case "stop": { const l = live.get(id); if (l) { for (const q of l.queue.splice(0)) putItem(id, { ...q, state: "stopped" }); l.run?.stop(); } return {}; }
    case "restore": idle(id); restore(id, body.n); return {};
    case "drop": { idle(id); const f = store.reel(id); if (f.options.length > 1) change(id, { ...f, options: f.options.filter((o) => o.name !== body.option) }); return {}; }
    case "images": {
      idle(id);
      jobSend(id, "export", { state: "on", progress: 0 });
      try {
        const files = await shots.exportAll(id, body.option, body.size, await store.exportDir(id), (progress) => jobSend(id, "export", { state: "on", progress }));
        store.markExported(id, body.option ? [body.option] : store.reel(id).options.map((o) => o.name));
        sendMeta(id);
        store.addMade(id, files.map((file) => ({ file })));
        jobSend(id, "export", { state: "done", count: files.length });
      } catch (e) { jobSend(id, "export", { state: "error", error: e.message }); }
      return {};
    }
    case "film": {
      idle(id);
      if (filming) throw Object.assign(new Error("Another video is being made. One at a time keeps your computer quick."), { status: 409 });
      filming = true;
      jobSend(id, "export", { state: "on", progress: 0 });
      try {
        const f = await shots.film(id, body.option, body.size, await store.exportDir(id), (progress) => jobSend(id, "export", { state: "on", progress }));
        store.markExported(id, [body.option]);
        sendMeta(id);
        store.addMade(id, [{ file: f }]);
        jobSend(id, "export", { state: "done" });
      } catch (e) { jobSend(id, "export", { state: "error", error: e.message }); } finally { filming = false; }
      return {};
    }
    case "folder": { const f = store.made(id).find((x) => existsSync(x.file)); if (!f) throw Object.assign(new Error("Nothing exported from this project is there. It may have been moved or deleted."), { status: 404 }); show(f.file); return {}; }
  }
  throw Object.assign(new Error("Not found"), { status: 404 });
}

// ---- HTTP ----
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".map": "application/json", ".json": "application/json", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff" };
const json = (res: ServerResponse, status: number, body: any) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function file(req: IncomingMessage, res: ServerResponse, base: string, rel: string) {
  const p = normalize(join(base, rel));
  if (!p.startsWith(base + sep) || !existsSync(p) || !statSync(p).isFile()) return json(res, 404, { error: "Not found" });
  const size = statSync(p).size, head: OutgoingHttpHeaders = { "content-type": TYPES[extname(p)] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": String(res.getHeader("cache-control") ?? "no-cache") };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (m && (m[1] || m[2]) && size) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (start > end) { res.writeHead(416, { "content-range": `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 });
    return createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, "content-length": size });
  createReadStream(p).pipe(res);
}
const body = async (req: IncomingMessage) => { let s = ""; for await (const c of req) { s += c; if (s.length > 4e7) throw Object.assign(new Error("Too large"), { status: 413 }); } return s ? JSON.parse(s) : {}; };
const HOSTS: Set<string | undefined> = new Set();

const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  try {
    // Only this computer, and only this page: another website open in the browser must not be able to start Claude.
    if (!HOSTS.has(req.headers.host)) return json(res, 403, { error: "Forbidden" });
    if (req.headers.origin && !HOSTS.has(req.headers.origin.replace(/^http:\/\//, ""))) return json(res, 403, { error: "Forbidden" });
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (path === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      res.write("retry: 1000\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (path.startsWith("/api/")) {
      if (req.method !== "GET" && !(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "JSON only" });
      return json(res, 200, await api(req.method ?? "GET", path.slice(5).split("/"), req.method === "GET" ? {} : await body(req)));
    }
    // Claude's own tools. The address is a secret that lives as long as the turn.
    const mcp = /^\/mcp\/([0-9a-f]{48})$/.exec(path);
    if (mcp) {
      if (req.method !== "POST" || req.headers.origin) { res.writeHead(405); return res.end(); }
      const r = await tools.answer(mcp[1], await body(req));
      if (r.body) return json(res, r.status, r.body);
      res.writeHead(r.status); return res.end();
    }
    const heard = /^\/sound\/([a-z0-9-]+)\/(option-\d+)$/.exec(path);
    if (heard) {
      const b = sound.play(heard[1], store.reel(heard[1]).options.find((o) => o.name === heard[2])?.html ?? "", Number(new URL(req.url ?? "/", "http://x").searchParams.get("seconds")));
      if (!b) { res.writeHead(204); return res.end(); }
      res.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store", "content-length": b.length }); return res.end(b);
    }
    // Designs are Claude's pages: they may show brand pictures and nothing else. No scripts, no network.
    const design = /^\/design\/([a-z0-9-]+)\/(sheet\/|motion\/|before\/)?(option-\d+)$/.exec(path);
    if (design || path === "/design/blank") {
      let html = "<!doctype html><html><head><link rel=\"stylesheet\" href=\"/design/fonts.css\"></head><body></body></html>";
      if (design) {
        const d = store.reel(design[1]), o = d.options.find((x) => x.name === design[3]);
        if (!o) return json(res, 404, { error: "Not found" });
        const row = (list: [number, number, number][]) => `<!doctype html><body style="margin:20px 0 0 20px;background:#777;white-space:nowrap;font-size:0">${list.map(([w, h, k]) => `<div style="display:inline-block;overflow:hidden;width:${w * k}px;height:${h * k}px;margin-right:20px"><iframe src="/design/${design[1]}/${o.name}" style="border:0;width:${w}px;height:${h}px;transform:scale(${k});transform-origin:0 0"></iframe></div>`).join("")}</body>`;
        html = !design[2] ? o.html : design[2] === "before/" ? tools.before(design[1], design[3]) ?? o.html : design[2] === "motion/" ? row(Array(6).fill([1080, 1920, shots.MOTION_W / 1080])) : row(d.sizes.map((z) => [SIZES[z].w, SIZES[z].h, shots.SHEET_H / SIZES[z].h]));
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; script-src 'none'; object-src 'none'; img-src 'self' data: blob:; connect-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'" });
      return res.end(html);
    }
    if (path === "/design/fonts.css" || path.startsWith("/design/fonts/")) { res.setHeader("cache-control", path === "/design/fonts.css" ? "no-store" : "max-age=86400"); return file(req, res, join(APP, "web/fonts"), path === "/design/fonts.css" ? "fonts.css" : path.slice(14)); }
    const pic = /^\/brand\/([a-z0-9-]+)\/(?:(inspiration)\/)?([^/]+)$/.exec(path);
    if (pic && (brands.PIC.test(pic[3]) || (!pic[2] && (brands.MODEL.test(pic[3]) || brands.DRAWING.test(pic[3]))))) { res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'"); return file(req, res, join(brands.dir(pic[1]), pic[2] ?? ""), pic[3]); }
    if (path === "/") return file(req, res, join(APP, "web"), "index.html");
    if (path === "/style.css") return file(req, res, join(APP, "web"), "style.css");
    if (path.startsWith("/dist/")) return file(req, res, join(DATA, ".web"), path.slice(6));
    const media = /^\/drafts\/([a-z0-9-]+)\/(voice|out|preview)\/([\w.-]+)$/.exec(path);
    if (media) return file(req, res, join(DATA, media[1], media[2]), media[3]);
    json(res, 404, { error: "Not found" });
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, e.status ?? 500, { error: String(e.message ?? e) });
  }
}).on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EADDRINUSE") throw e;
  console.log(`Ghostwand is probably already running: http://localhost:${PORT}`);
  process.exit(1);
}).listen(PORT, "127.0.0.1", () => {
  const { port } = server.address() as AddressInfo;
  for (const h of ["localhost", "127.0.0.1"]) HOSTS.add(`${h}:${port}`);
  shots.setOrigin(`http://127.0.0.1:${port}`);
  // The app window waits for this line.
  console.log(`READY http://127.0.0.1:${port}`);
});
const quit = () => { for (const l of live.values()) l.run?.stop(); process.exit(0); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, quit);
// The app crashed or was killed: a server left behind would hold memory for as long as the computer is on.
if (process.send) process.on("disconnect", quit);
