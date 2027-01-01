// The app: its own window around the local server, which it starts and stops.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { check, during, length, seek } from "../shared/page.ts";
import { updates } from "./update.ts";
import { BrowserWindow, Menu, app, dialog, nativeImage, nativeTheme, session, shell, screen } from "electron";
import type { ChildProcess } from "node:child_process";
import type { MenuItemConstructorOptions } from "electron";
import type { Draft, FilmAsk, ShotAsk, StudyAsk, ToApp, Update, VisitAsk } from "../shared/types.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
app.setName("Ghostwand");
if (process.env.GHOSTWAND_USER_DATA) app.setPath("userData", process.env.GHOSTWAND_USER_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
const DEV = !!process.env.GHOSTWAND_DEV, MAC = process.platform === "darwin", WINDOWS = process.platform === "win32";
let server: ChildProcess | undefined, win: BrowserWindow | null | undefined, url: string | undefined, quitting = false, restarting = false, log = "", news: Update | null = null;
// The folder the code runs from while developing is not a version that could be replaced.
const { site = "", version } = JSON.parse(readFileSync(join(APP, "package.json"), "utf8")), SITE = DEV ? "" : (process.env.GHOSTWAND_SITE ?? site).replace(/\/$/, "");
const toServer = (m: object) => { if (server?.connected) server.send(m); };
const update = updates({ site: SITE, tell: (u) => { news = u; toServer({ type: "update", update: u }); } });

/** An app opened with its icon does not get the terminal's PATH, where claude lives. Windows gives every app the same, but not one that changed since. */
const shellPath = () => new Promise<string>((resolve) => {
  const { APPDATA = "", LOCALAPPDATA = "" } = process.env, home = (p: string) => join(homedir(), p);
  const more = WINDOWS ? [home(".local/bin"), APPDATA && join(APPDATA, "npm"), LOCALAPPDATA && join(LOCALAPPDATA, "Microsoft/WinGet/Links")] : [home(".local/bin"), ...(MAC ? ["/opt/homebrew/bin"] : [home(".npm-global/bin"), "/home/linuxbrew/.linuxbrew/bin"]), "/usr/local/bin"];
  const all = (path?: string) => resolve([...new Set([...(path ?? process.env.PATH ?? "").split(delimiter), ...more].filter(Boolean))].join(delimiter));
  if (WINDOWS) return all();
  execFile(process.env.SHELL || (MAC ? "/bin/zsh" : "/bin/bash"), ["-ilc", 'printf "\\n__PATH__%s\\n" "$PATH"'], { timeout: 5000 }, (_, out = "") => all(/__PATH__(.+)/.exec(out)?.[1]));
});
/** Lets the server stop Claude and exports before it goes. Windows knows no signals, so there it hears that the app has hung up. */
const stopServer = () => { if (!WINDOWS) return server?.kill(); if (server?.connected) { const s = server; s.disconnect(); setTimeout(() => s.kill(), 4000).unref(); } };

const settingsFile = () => join(app.getPath("userData"), "settings.json");
const paper = () => (nativeTheme.shouldUseDarkColors ? "#000000" : "#fcfcfc");
/** Windows and Linux draw their window buttons over the top right of our page; style.css leaves room for them. */
const buttons = () => ({ color: paper(), symbolColor: nativeTheme.shouldUseDarkColors ? "#a3a3a3" : "#66666e", height: 51 });
nativeTheme.on("updated", () => { if (!win) return; win.setBackgroundColor(paper()); if (!MAC) win.setTitleBarOverlay(buttons()); });

const PAGE = `const seek=${seek},check=${check},during=${during},length=${length},docs=()=>{const f=[...document.querySelectorAll("iframe")].map((x)=>x.contentDocument);return f.length?f:[document]},ready=()=>Promise.all([document,...docs()].map((d)=>d.fonts.ready)).then(()=>Promise.all(docs().flatMap((d)=>[...d.images]).map((i)=>i.decode().catch(()=>{})))).then(async()=>{for(let i=0;i<200&&document.documentElement.hasAttribute("data-wait");i++)await new Promise((r)=>setTimeout(r,50))}).then(()=>new Promise((r)=>setTimeout(r,60)));`;
let PATH = process.env.PATH, drawing: Promise<string> | undefined;
/** A window nobody sees, to take pictures of. It draws off screen: a hidden one gives no picture at all on Linux, and the colors of this very display on a Mac. */
const hidden = () => {
  const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen: true, partition: "studio" } });
  w.webContents.debugger.attach("1.3");
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return w;
};
async function openPage(w: BrowserWindow, page: string, width: number, height: number, fine = 4) {
  if (new URL(page).origin !== url) throw new Error("Not our page");
  const cdp = (m: string, p?: object) => w.webContents.debugger.sendCommand(m, p);
  await w.loadURL(page);
  // Only after a page is there: before the first load this crashes Electron.
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  // Designs look the same whatever the app's theme is.
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  const run = async (js: string) => { const r = await cdp("Runtime.evaluate", { expression: `(async()=>{${PAGE}${js}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] ?? "The page failed"); return r.result.value; };
  await run("await ready()");
  // 3D scenes are drawn by our own code. The page itself can never run any.
  await run(`docs().forEach((d)=>d.__fine=${Number(fine)})`);
  if (await run('return docs().some((d)=>d.querySelector("canvas[data-scene],canvas[data-ink]"))')) {
    drawing ??= fetch(`${url}/dist/scene.js`).then((r) => r.text()).catch((e) => { drawing = undefined; throw e; });
    const r = await cdp("Runtime.evaluate", { expression: await drawing });
    if (r.exceptionDetails) throw new Error("3D could not start");
    await run("await Scene3D.mountAll(docs())");
  }
  return { cdp, run };
}

/** Films a moving design: sets the clock to each frame, takes it, and hands it to ffmpeg. */
async function film({ key, url: page, width, height, out, sound }: FilmAsk) {
  const w = hidden(), wav = `${out}.part.wav`;
  try {
    const { cdp, run } = await openPage(w, page, width, height, 12), FPS = 30, frames = Math.round((await run("return length(document)")) / 1000 * FPS);
    if (!frames) throw new Error("This design does not move yet");
    if (sound) { const r = await fetch(`${page.replace("/design/", "/sound/")}?seconds=${frames / FPS}`); if (r.status === 200) writeFileSync(wav, Buffer.from(await r.arrayBuffer())); else sound = false; }
    const ff = spawn("ffmpeg", ["-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-", ...(sound ? ["-i", wav] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]), "-shortest", "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", `${out}.part.mp4`], { env: { ...process.env, PATH }, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (d) => (err = (err + d).slice(-500)));
    ff.stdin.on("error", () => {});
    const done = new Promise<void>((ok, no) => { ff.on("error", (e: NodeJS.ErrnoException) => no(new Error(e.code === "ENOENT" ? "A part of Ghostwand that makes videos is missing. Install the app again." : e.message))); ff.on("close", (c) => (c ? no(new Error(err || "ffmpeg failed")) : ok())); });
    done.catch(() => {});
    for (let i = 0; i < frames; i++) {
      if (ff.exitCode !== null) break;
      await run(`seek(document,${(i * 1000) / FPS});await new Promise((r)=>requestAnimationFrame(()=>r()))`);
      const { data } = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 96, clip: { x: 0, y: 0, width, height, scale: 1 } });
      if (!ff.stdin.write(Buffer.from(data, "base64"))) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done.catch(() => {})]);
      if (i % 6 === 0) toServer({ type: "progress", key, progress: Math.round((i / frames) * 97) });
    }
    ff.stdin.end();
    await done;
    renameSync(`${out}.part.mp4`, out);
    return { frames };
  } finally { w.destroy(); rmSync(`${out}.part.mp4`, { force: true }); rmSync(wav, { force: true }); }
}

/** Takes one picture at a time of a page of ours, at exact pixel size, in a window nobody sees. */
let shots: Promise<void> = Promise.resolve(), studio: BrowserWindow | undefined;
async function shoot({ key, url: page, width, height, check: look, moments, fine, jpeg }: ShotAsk) {
  if (!studio || studio.isDestroyed()) studio = hidden();
  const { cdp, run } = await openPage(studio, page, width, height, fine);
  // A still shows the finished design; a strip shows moments from start to end.
  await run(moments ? `const d=docs(),t=length(d[0]);d.forEach((x,i)=>seek(x,[0.03,0.14,0.28,0.45,0.65,1][i]*(t-1800)))` : "docs().forEach((d)=>seek(d,Infinity))");
  const checks = look ? await run("return docs().map((d)=>{try{const l=check(d);return [...l,...during(d,check,seek,length)]}catch{return []}})") : undefined;
  const { data } = await cdp("Page.captureScreenshot", { ...(jpeg ? { format: "jpeg", quality: 88 } : { format: "png" }), clip: { x: 0, y: 0, width, height, scale: 1 } });
  toServer({ type: "shot", key, png: data, checks });
}

/** Looks into one design for Claude: chosen moments, a part of it up close, or how much moves from one tenth of a second to the next. */
async function study({ key, url: page, width, height, times, area, motion }: StudyAsk) {
  if (!studio || studio.isDestroyed()) studio = hidden();
  const { cdp, run } = await openPage(studio, page, width, height, motion ? 1 : 6), ms = await run("return length(document)"), pics: string[] = [], out: any = { type: "study", key, seconds: ms / 1000, pics };
  const at = async (t: number | null) => run(`seek(document,${t === null ? "Infinity" : Math.min(t * 1000, ms || Infinity)});await new Promise((r)=>requestAnimationFrame(()=>r()))`);
  const [x, y, w, h] = area ?? [0, 0, 1, 1], clip = { x: x * width, y: y * height, width: Math.min(w, 1 - x) * width, height: Math.min(h, 1 - y) * height }, scale = Math.min(area ? 3 : 1, (times.length > 4 ? 620 : times.length > 1 ? 900 : 1400) / Math.max(clip.width, clip.height));
  for (const t of times) { await at(t); pics.push((await cdp("Page.captureScreenshot", { format: "jpeg", quality: 88, clip: { ...clip, scale } })).data); }
  if (motion) {
    const n = Math.max(2, Math.min(150, Math.round(ms / 100))), step = ms / 1000 / n; let was: Buffer | null = null; out.motion = []; out.step = step;
    for (let i = 0; i <= n; i++) {
      await at(i * step);
      const { data } = await cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height, scale: 120 / width } }), now = nativeImage.createFromBuffer(Buffer.from(data, "base64")).toBitmap();
      if (was) { let d = 0; for (let k = 0; k < now.length; k++) d += Math.abs(now[k] - was[k]); out.motion.push(d / now.length / 255); }
      was = now;
    }
  }
  toServer(out);
}

/** Opens a public page out of sight, with nothing of the user's in it, and brings back words, colors and pictures. */
async function visit({ url: page, look }: VisitAsk) {
  const w = new BrowserWindow({ show: false, width: 1440, height: 1800, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true, partition: `visit-${Date.now()}` } });
  const s = w.webContents.session;
  s.setPermissionRequestHandler((_, __, ok) => ok(false));
  s.on("will-download", (e) => e.preventDefault());
  // The page must not reach this app's own server.
  s.webRequest.onBeforeRequest((d, ok) => ok({ cancel: new URL(d.url).origin === url }));
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  try {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let failed: string | undefined;
    w.webContents.on("did-fail-load", (_, code, why, __, main) => { if (main && code !== -3) failed = why; });
    let status = 0;
    w.webContents.on("did-navigate", (_, __, code) => (status = code));
    // Many sites never finish loading, so a page that is there counts.
    await Promise.race([w.loadURL(page).catch((e) => { failed ??= e.message; }), wait(15_000)]);
    if (status >= 400) throw new Error(`That page answered with an error (${status})`);
    if (failed && !status) throw new Error("That page could not be opened. Check the link and your connection.");
    await wait(1200);
    // Some pages put their words in late.
    for (let i = 0; i < 12 && (await w.webContents.executeJavaScript("(document.body?.innerText ?? '').trim().length").catch(() => 0)) < 60; i++) await wait(500);
    const got = await w.webContents.executeJavaScript(`(${collect})()`);
    if (look) got.looks = await views(w, look).catch(() => []);
    return got;
  } finally { w.destroy(); }
}
/** Runs inside the visited page. */
/** What a visitor sees: moments of the page's own video if it has one, else the page from the top. */
async function views(w: BrowserWindow, most: number) {
  const d = w.webContents.debugger, out: any = [], run = (js: string) => w.webContents.executeJavaScript(js);
  d.attach("1.3");
  const grab = async (c: { x: number; y: number; width: number; height: number }) => out.push((await d.sendCommand("Page.captureScreenshot", { format: "jpeg", quality: 82, captureBeyondViewport: true, clip: { ...c, scale: Math.min(1, 900 / Math.max(c.width, c.height)) } })).data);
  const v = await run(`(() => { for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e); if (/fixed|sticky/.test(s.position) && /cookie|consent|accept all/i.test(e.innerText?.slice(0, 600) ?? "")) e.remove(); }
    // Boxes over the page (cookies, "sign up"), with the shade behind them. Nothing is agreed to.
    for (const e of document.querySelectorAll("[role=dialog],[aria-modal=true],dialog[open]")) { let p = e; while (p.parentElement && p.parentElement !== document.body && !p.parentElement.querySelector("main,article,header,video")) p = p.parentElement; p.remove(); }
    const v = [...document.querySelectorAll("video")].map((e) => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.width >= 200 && r.height >= 200 && e.duration > 0 && isFinite(e.duration)).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0];
    if (!v) return null; window.__v = v[0]; v[0].muted = true; v[0].pause(); const r = v[1]; return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, seconds: v[0].duration }; })()`);
  if (v && !/^\/?$/.test(new URL(w.webContents.getURL()).pathname)) {
    const { seconds, ...clip } = v;
    for (const k of [0.02, 0.2, 0.4, 0.6, 0.8, 0.97].slice(0, most)) { await run(`new Promise((r) => { const t = setTimeout(r, 1500); __v.addEventListener("seeked", () => { clearTimeout(t); setTimeout(r, 120); }, { once: true }); __v.currentTime = ${k * seconds}; })`); await grab(clip); }
    return out;
  }
  const high = await run("document.documentElement.scrollHeight");
  for (let i = 0; i < Math.min(2, most) && i * 1500 < Math.max(1, high - 300); i++) await grab({ x: 0, y: i * 1500, width: 1440, height: Math.min(1500, Math.max(400, high - i * 1500)) });
  return out;
}

const collect = String(async function () {
  // Scroll through once: many pages load pictures only when seen.
  for (let y = 0; y < Math.min(document.body.scrollHeight, 9000); y += 900) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); }
  scrollTo(0, 0);
  const meta = (n: string) => document.querySelector<HTMLMetaElement>(`meta[name="${n}"],meta[property="${n}"]`)?.content ?? "", abs = (u: string) => { try { return new URL(u, location.href).href; } catch { return ""; } };
  const images: any[] = [], add = (i: any) => { if (i.src && !/^(data|blob):/.test(i.src)) images.push(i); };
  const near = (e: Element | null) => { for (let p = e, k = 0; p && k < 5; p = p.parentElement, k++) { const h = p.querySelector("h1,h2,h3"); if (h) return (h.textContent ?? "").trim().slice(0, 80); } return ""; };
  const top = (e: Element) => !!e.closest("header,nav,[class*=header i],[class*=navbar i]") && e.getBoundingClientRect().top + scrollY < 200;
  const mark = [...document.querySelectorAll("svg")].find((e) => { const r = e.getBoundingClientRect(); return top(e) && r.width >= 20 && r.left < innerWidth / 2 && (e.closest("a") || /logo/i.test(e.outerHTML.slice(0, 300))); });
  if (mark && !mark.querySelector("use")) { const c = mark.cloneNode(true) as SVGSVGElement, r = mark.getBoundingClientRect(); c.setAttribute("xmlns", "http://www.w3.org/2000/svg"); c.setAttribute("width", String(Math.round(r.width * 8))); c.setAttribute("height", String(Math.round(r.height * 8))); c.style.color = getComputedStyle(mark).color; if (getComputedStyle(mark).fill && !c.getAttribute("fill")) c.setAttribute("fill", getComputedStyle(mark).fill); if (c.outerHTML.length < 60_000) images.push({ src: "inline:logo", svg: c.outerHTML, alt: "logo", w: Math.round(r.width), h: Math.round(r.height), logo: true }); }
  for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"],link[rel="icon"][type="image/svg+xml"],link[rel="icon"][sizes="512x512"],link[rel="icon"][sizes="192x192"]')) add({ src: l.href, alt: "icon", w: 180, h: 180, icon: true });
  const pics = [...document.images].map((e) => ({ src: e.currentSrc || e.src, alt: e.alt, w: e.naturalWidth, h: e.naturalHeight, near: near(e), logo: top(e) })).filter((i) => i.w >= 200 || i.logo || (/\.svg/.test(i.src) && i.w >= 100));
  pics.sort((a, b) => Number(b.logo) - Number(a.logo) || b.w * b.h - a.w * a.h).slice(0, 18).forEach(add);
  if (meta("og:image")) add({ src: abs(meta("og:image")), alt: "share picture", w: 1200, h: 630 });
  const count: Record<string, number> = {}, cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const hit = (c: string, n: number) => { if (!c || /^(transparent|rgba\(0, 0, 0, 0\))$/.test(c)) return; cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; if (a < 200) return; const x = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join(""); count[x] = (count[x] ?? 0) + n; };
  for (const e of [...document.querySelectorAll("body,header,main,section,footer,h1,h2,p,a,button,[class*=btn i],[class*=button i]")].slice(0, 1500)) { const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (!r.width) continue; hit(s.backgroundColor, /^(A|BUTTON)$/.test(e.tagName) ? 6 : Math.min(20, (r.width * r.height) / 1e5)); if (/^(H1|H2|A|P|BUTTON)$/.test(e.tagName)) hit(s.color, 1); }
  const links = [...new Set([...document.querySelectorAll("a[href]")].map((a) => abs(a.getAttribute("href") ?? "")).filter((u) => /^https?:/.test(u)).map((u) => u.split("#")[0]))].slice(0, 400);
  return { links, title: document.title.slice(0, 200), description: (meta("description") || meta("og:description")).slice(0, 500), text: document.body.innerText.replace(/\n{3,}/g, "\n\n").slice(0, 20_000), images: images.slice(0, 30), colors: Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([c]) => c) };
});

async function startServer(): Promise<string> {
  const data = join(app.getPath("userData"), "reels");
  mkdirSync(data, { recursive: true });
  PATH = [join(APP, "server/bin"), await shellPath()].join(delimiter);
  const env = { ...process.env, PATH, GHOSTWAND_DATA: data, GHOSTWAND_EXPORTS: process.env.GHOSTWAND_USER_DATA ? join(app.getPath("userData"), "Exports") : join(app.getPath("downloads"), "Ghostwand"), PORT: url ? new URL(url).port : process.env.GHOSTWAND_PORT ?? "0", ELECTRON_RUN_AS_NODE: "1", GHOSTWAND_THEME: nativeTheme.themeSource };
  // The live app keeps one address, so the page remembers its choices from one start to the next.
  if (DEV && !url && !process.env.GHOSTWAND_USER_DATA) env.PORT = await new Promise<string>((r) => { const s = createServer().once("error", () => r("0")).listen(4477, "127.0.0.1", () => s.close(() => r("4477"))); });
  return new Promise((resolve, reject) => {
    const s = server = spawn(process.execPath, [join(APP, "server/index.ts")], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    s.on("message", (raw) => {
      const m = raw as ToApp;
      if (m.type === "shot") shots = shots.then(() => shoot(m)).catch((e) => toServer({ type: "shot", key: m.key, error: e.message }));
      if (m.type === "study") shots = shots.then(() => study(m)).catch((e) => toServer({ type: "study", key: m.key, error: e.message }));
      if (m.type === "film") film(m).then((r) => r, (e) => ({ error: e.message })).then((r) => toServer({ type: "film", key: m.key, ...r }));
      if (m.type === "visit") visit(m).then((page) => ({ page }), (e) => ({ error: e.message })).then((r) => toServer({ type: "visit", key: m.key, ...r }));
      if (m.type === "install") { if (news?.state === "ready") { quitting = true; stopServer(); } update.install(); if (quitting) setTimeout(() => { app.relaunch(); app.exit(0); }, 20_000); }
      if (m.type === "reload") { drawing = undefined; win?.webContents.reload(); }
      if (m.type === "theme") { nativeTheme.themeSource = m.theme; writeFileSync(settingsFile(), JSON.stringify({ theme: m.theme })); }
      if (m.type === "show") { if (m.inFolder) shell.showItemInFolder(m.file); else shell.openPath(m.file); }
    });
    s.stderr?.on("data", (d) => { log = (log + d).slice(-4000); process.stderr.write(d); });
    createInterface({ input: s.stdout! }).on("line", (l) => { const m = /^READY (.+)/.exec(l); if (m) { if (news) toServer({ type: "update", update: news }); resolve(m[1]); } });
    s.on("error", reject);
    s.on("exit", (code) => {
      if (restarting) return;
      const why = /Error: (.+)/.exec(log)?.[1] ?? `It stopped with code ${code}.`;
      reject(new Error(why));
      if (DEV) { if (url && !quitting) broken(why); return; }
      if (url && !quitting) { dialog.showErrorBox("Ghostwand stopped", `${why}\n\nYour work is saved. Open the app again to continue.`); app.exit(1); }
    });
  });
}

/** While developing: what went wrong, in the window. The next save tries again. */
function broken(why: unknown) {
  console.error("[dev]", why);
  const safe = String(why).replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;")), dark = nativeTheme.shouldUseDarkColors;
  const page = `<body style="margin:0;height:100vh;display:grid;place-content:center;gap:12px;font:15px/1.5 -apple-system,system-ui;-webkit-app-region:drag;background:${paper()};color:${dark ? "#eee" : "#18181b"}"><b style="font-size:20px">The code has an error</b><pre style="margin:0;max-width:720px;white-space:pre-wrap;font:13px/1.5 ui-monospace,monospace;opacity:.75">${safe}</pre><span style="opacity:.6">Fix it and save. The app comes back by itself.</span></body>`;
  if (!win) createWindow();
  win?.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`).catch(() => {});
}
/** While developing: a change in server/ or shared/ restarts the server on the same address, one in main.ts or shared/page.ts the app, but never in the middle of Claude's work. */
function watchSource() {
  let timer: NodeJS.Timeout | undefined, whole = false, running = false;
  const place = () => { try { return new URL(win!.webContents.getURL()).hash; } catch { return ""; } };
  let at = place();
  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(restart, ms); };
  const restart = async () => {
    if (running) return later(300);
    const s = url && (await fetch(`${url}/api/state`).then((r) => r.json()).catch(() => null));
    if (s?.drafts.some((d: Draft) => d.working) || s?.job) return later(1500);
    running = true;
    try {
      if (win?.webContents.getURL().startsWith("http")) at = place();
      if (whole) {
        whole = false;
        const bad = await new Promise((r) => execFile(process.execPath, ["--check", fileURLToPath(import.meta.url)], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }, (e, _, err) => r(e && err)));
        if (bad) return broken(bad);
        quitting = true;
        stopServer();
        app.relaunch({ args: [...process.argv.slice(1).filter((a) => !a.startsWith("--at=")), `--at=${at}`] });
        return app.exit(0);
      }
      restarting = true;
      const gone = new Promise<unknown>((r) => (!server || server.exitCode !== null || server.signalCode ? r(null) : server.once("exit", r)));
      stopServer();
      await gone;
      restarting = false; log = ""; drawing = undefined;
      url = await startServer();
      if (!win) createWindow(); else if (win.webContents.getURL().startsWith(url)) win.webContents.reload(); else win.loadURL(`${url}/${at}`);
      console.log("[dev] server restarted");
    } catch (e) { broken(e.message); } finally { running = false; }
  };
  for (const d of ["server", "shared"]) watch(join(APP, d), { recursive: true }, (_, f) => { if (/\.ts$/.test(f ?? "")) { if (d === "shared" && f === "page.ts") whole = true; later(250); } }); // this file runs page.ts too
  watch(join(APP, "desktop"), (_, f) => { if (f === "main.ts") { whole = true; later(250); } });
}

const boundsFile = () => join(app.getPath("userData"), "window.json");
function createWindow() {
  let bounds: { width: number; height: number; x?: number; y?: number } = { width: 1440, height: 900 };
  try { bounds = JSON.parse(readFileSync(boundsFile(), "utf8")); } catch {}
  // Never larger than the screen it opens on, so the bottom does not end up behind the Dock or taskbar.
  const area = screen.getDisplayMatching({ x: 0, y: 0, ...bounds }).workArea;
  bounds = { ...bounds, width: Math.min(bounds.width, area.width), height: Math.min(bounds.height, area.height) };
  if (bounds.y !== undefined) { bounds.x = Math.min(Math.max(bounds.x ?? 0, area.x), area.x + area.width - bounds.width); bounds.y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - bounds.height); }
  win = new BrowserWindow({
    ...bounds, minWidth: 1040, minHeight: 640, show: false, title: "Ghostwand",
    ...(MAC ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 19 } } : { titleBarStyle: "hidden", titleBarOverlay: buttons() }),
    ...(process.platform === "linux" && { icon: join(APP, "desktop/icon.png") }),
    backgroundColor: paper(),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once("ready-to-show", () => win?.show());
  win.on("close", (e) => {
    try { writeFileSync(boundsFile(), JSON.stringify(win?.getNormalBounds())); } catch {}
    // Outside a Mac, closing the window is quitting. The question comes while the window is still there.
    if (!MAC && !quitting && url) { e.preventDefault(); app.quit(); }
  });
  win.on("closed", () => (win = null));
  // Only our own page lives in this window; web links open in the browser.
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:/.test(u)) shell.openExternal(u); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, u) => { if (new URL(u).origin !== url) e.preventDefault(); });
  win.webContents.session.setPermissionRequestHandler((_, what, ok) => ok(what === "notifications"));
  const at = process.argv.find((a) => a.startsWith("--at="))?.slice(5) ?? "";
  if (url) win.loadURL(url + "/" + at);
}

async function lookNow() {
  const r = await update.look().then((u) => (u ? { message: `Ghostwand ${u.version} is available`, detail: "You can keep working. A note appears in the app when it is ready." } : { message: "You have the newest version", detail: `Ghostwand ${version}` }), () => ({ message: "Could not look for updates", detail: "Check your connection and try again." }));
  dialog.showMessageBox({ type: "info", ...r });
}
const own: MenuItemConstructorOptions = { role: "appMenu", submenu: [{ role: "about" }, ...(SITE ? [{ label: "Check for Updates…", click: () => void lookNow() }] : []), { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] };
Menu.setApplicationMenu(Menu.buildFromTemplate([
  // Outside a Mac the menu itself is not shown, but its keys work.
  ...(MAC ? [own] : []), { role: "fileMenu" }, { role: "editMenu" },
  { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
  { role: "windowMenu" },
]));

app.on("second-instance", () => { if (!win && url) createWindow(); win?.show(); win?.focus(); });
app.on("activate", () => { if (!win && url) createWindow(); });
// On a Mac, closing the window keeps agents and exports going, as Mac apps do. Quitting stops them, so it asks first.
app.on("window-all-closed", () => { if (!MAC) app.quit(); });
app.on("before-quit", async (e) => {
  if (quitting || !url) { stopServer(); return; }
  e.preventDefault();
  const s = await fetch(`${url}/api/state`).then((r) => r.json()).catch(() => null);
  const busy = s?.drafts.filter((d: Draft) => d.working).length ?? 0;
  if ((busy || s?.job) && dialog.showMessageBoxSync({ type: "question", buttons: ["Quit", "Keep working"], defaultId: 1, cancelId: 1, message: busy ? `Claude is still working on ${busy === 1 ? "a project" : `${busy} projects`}` : "An export or recording is still running", detail: "Quitting stops it. Changes made so far are kept." }) === 1) return;
  quitting = true;
  stopServer();
  app.quit();
});
app.on("quit", stopServer);

app.whenReady().then(async () => {
  try { nativeTheme.themeSource = JSON.parse(readFileSync(settingsFile(), "utf8")).theme; } catch {}
  // Nothing of an earlier version of the app may stay behind in the window.
  await session.defaultSession.clearCache().catch(() => {});
  try { url = await startServer(); createWindow(); if (DEV) watchSource(); }
  catch (e) {
    if (DEV) { broken(e.message); return watchSource(); } dialog.showErrorBox("Ghostwand could not start", e.message); app.exit(1); }
});
