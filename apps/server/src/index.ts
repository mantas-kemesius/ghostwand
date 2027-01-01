// The server of Ghostwand, a Cloudflare Worker. Installed apps depend on the addresses and answers of /api/update and /download: never change them.
import { releases, summary, type Env } from "./releases.ts";
import { guess, newest, systemOf, systemsOf, type System } from "./systems.ts";
import { newer, parse } from "./version.ts";

const SHARED = "public, s-maxage=300, stale-while-revalidate=600";
const empty = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });
const json = (body: unknown, status = 200, cache = "no-store") => Response.json(body, { status, headers: { "Cache-Control": cache } });
const redirect = (to: string, cache = "no-store") => empty(302, { Location: to, "Cache-Control": cache });

/** What is offered to which computer, and the file that updates it. Before Windows and Linux there was no platform: that is a Mac. */
const UPDATES: Record<string, [System, string]> = { "darwin arm64": ["mac", "Ghostwand-mac-arm64.zip"], "win32 x64": ["windows", "Ghostwand-windows-x64.exe"], "linux x64": ["linux", "Ghostwand-linux-x64.AppImage"] };

/** Asked by every installed app, every few hours: /api/update?version=0.1.0&arch=arm64&platform=darwin. 204 means nothing newer. The answer is in the form macOS expects. Windows and Linux read name and notes from it, and get the files from /api/update/files. */
async function update(query: URLSearchParams, env: Env): Promise<Response> {
  const version = query.get("version"), key = `${query.get("platform") ?? "darwin"} ${query.get("arch")}`, mine = Object.hasOwn(UPDATES, key) ? UPDATES[key] : null;
  if (!parse(version)) return json({ error: "version is missing, such as 1.2.3" }, 400);
  const r = mine && newest(await releases(env), mine[0]);
  if (!mine || !r || !newer(r.version, version)) return empty(204, { "Cache-Control": SHARED });
  return json({ url: r.files[mine[1]], name: r.version, notes: summary(r.notes), pub_date: r.date }, 200, SHARED);
}

/** Where the app on Windows and Linux gets its update: first latest.yml or latest-linux.yml, then the file named in it. Both of the newest release. */
async function file(name: string, env: Env): Promise<Response> {
  const system = systemOf(name), r = system && newest(await releases(env), system);
  return r ? redirect(r.files[name]) : empty(404, { "Cache-Control": "no-store" });
}

const DOWNLOADS: Record<string, [System, string]> = { mac: ["mac", "Ghostwand.dmg"], windows: ["windows", "Ghostwand-windows-x64.exe"], linux: ["linux", "Ghostwand-linux-x64.deb"], appimage: ["linux", "Ghostwand-linux-x64.AppImage"] };
/** /download leads to the newest app for the computer that asks, /download?for=windows (mac, linux, appimage) to that one. Without one, to the releases on GitHub. */
async function download(asked: string | null, agent: string, env: Env): Promise<Response> {
  const want = asked ?? String(guess(agent)), mine = Object.hasOwn(DOWNLOADS, want) ? DOWNLOADS[want] : null;
  const r = mine && await releases(env).then((l) => newest(l, mine[0]), () => undefined);
  return redirect((mine && r?.files[mine[1]]) || `https://github.com/${env.REPO}/releases`, asked && r ? "public, s-maxage=300" : "no-store");
}

/** Every version and the systems it is finished for, newest first: what a website needs for its download button and its list of changes. Public, so a page on any address may read it. */
const all = async (env: Env) => {
  const r = json((await releases(env)).map((r) => ({ version: r.version, date: r.date, url: r.url, notes: r.notes, systems: systemsOf(r) })), 200, SHARED);
  r.headers.set("Access-Control-Allow-Origin", "*");
  return r;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname: path, searchParams: query } = new URL(request.url), FILES = "/api/update/files/";
    const answer = path === "/api/update" ? () => update(query, env)
      : path.startsWith(FILES) ? () => file(path.slice(FILES.length), env)
      : path === "/api/releases" ? () => all(env)
      : path === "/download" ? () => download(query.get("for"), request.headers.get("user-agent") ?? "", env)
      : null;
    if (!answer) return json({ error: "There is nothing here" }, 404);
    if (request.method !== "GET" && request.method !== "HEAD") return empty(405, { Allow: "GET, HEAD" });
    try { return await answer(); } catch (e) {
      console.error(path, e);
      return json({ error: "Could not look for a new version" }, 503);
    }
  },
};
