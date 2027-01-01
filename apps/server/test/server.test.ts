import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";

import server from "../src/index.ts";
import { summary } from "../src/releases.ts";
import { guess } from "../src/systems.ts";

const asset = (tag: string, name: string, state = "uploaded") => ({ name, state, browser_download_url: `https://x.co/${tag}/${name}` });
const MAC = ["Ghostwand-mac-arm64.zip", "Ghostwand.dmg"], WINDOWS = ["Ghostwand-windows-x64.exe", "latest.yml"], LINUX = ["Ghostwand-linux-x64.deb", "Ghostwand-linux-x64.AppImage", "latest-linux.yml"];
const raw = (tag: string, more = {}, names = [...MAC, ...WINDOWS, ...LINUX]) => ({ tag_name: tag, draft: false, prerelease: false, published_at: "2027-01-02T10:00:00Z", body: "## What's Changed\n* **Faster** exports, see [docs](https://x.co)", html_url: "https://x.co/r", assets: names.map((n) => asset(tag, n)), ...more });
const list = [raw("v0.9.0"), raw("v0.10.0", {}, [...MAC, ...LINUX]), raw("v0.11.0", { draft: true }), raw("v0.12.0", { prerelease: true }), raw("nightly"), raw("v0.10.1", { assets: [asset("v0.10.1", MAC[0], "starter"), asset("v0.10.1", MAC[1]), asset("v0.10.1", WINDOWS[0])] })];
const github = createServer((_, r) => r.end(JSON.stringify(list)));
await new Promise<void>((ok) => github.listen(0, "127.0.0.1", ok)); after(() => github.close());
const env = { REPO: "me/app", GITHUB_API_URL: `http://127.0.0.1:${(github.address() as { port: number }).port}` };

async function call(path: string, query: Record<string, string> = {}, method = "GET", agent = "") {
  const r = await server.fetch(new Request(`https://x.co${path}?${new URLSearchParams(query)}`, { method, headers: { "user-agent": agent } }), env), text = await r.text();
  return { status: r.status, to: r.headers.get("location") ?? "", body: text ? JSON.parse(text) : null };
}

test("an older app is told of the newest complete release", async () => {
  const r = await call("/api/update", { version: "0.9.0", arch: "arm64" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { url: "https://x.co/v0.10.0/Ghostwand-mac-arm64.zip", name: "0.10.0", notes: "Faster exports, see docs", pub_date: "2027-01-02T10:00:00Z" });
});
test("nothing for the newest app, a later one, or another processor", async () => {
  for (const q of [{ version: "0.10.0", arch: "arm64" }, { version: "1.0.0", arch: "arm64" }, { version: "0.1.0", arch: "x64" }]) assert.equal((await call("/api/update", q)).status, 204);
  assert.equal((await call("/api/update", { version: "x", arch: "arm64" })).status, 400);
  assert.equal((await call("/api/update", { version: "0.1.0" }, "POST")).status, 405);
});
test("Windows and Linux get theirs, and a release without files for one is not offered to it", async () => {
  const on = (version: string, platform: string, arch = "x64") => call("/api/update", { version, arch, platform });
  assert.equal((await on("0.8.0", "win32")).body.name, "0.9.0"); assert.equal((await on("0.9.0", "win32")).status, 204);
  assert.equal((await on("0.9.0", "linux")).body.name, "0.10.0"); assert.equal((await on("0.1.0", "linux", "arm64")).status, 204); assert.equal((await on("0.1.0", "constructor")).status, 204);
  assert.equal((await call("/api/update/files/latest.yml")).to, "https://x.co/v0.9.0/latest.yml"); assert.equal((await call("/api/update/files/latest-linux.yml")).to, "https://x.co/v0.10.0/latest-linux.yml");
  assert.equal((await call("/api/update/files/Ghostwand-windows-x64.exe")).to, "https://x.co/v0.9.0/Ghostwand-windows-x64.exe"); assert.equal((await call("/api/update/files/../secret")).status, 404);
});
const AGENTS = { windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140", mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari", linux: "Mozilla/5.0 (X11; Linux x86_64) Firefox/140", phone: "Mozilla/5.0 (Linux; Android 15) Chrome/140", iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)" };
test("the download fits the computer that asks, or the one asked for", async () => {
  const from = async (query: Record<string, string>, agent = "") => (await call("/download", query, "GET", agent)).to;
  assert.equal(await from({}, AGENTS.mac), "https://x.co/v0.10.0/Ghostwand.dmg"); assert.equal(await from({}, AGENTS.windows), "https://x.co/v0.9.0/Ghostwand-windows-x64.exe"); assert.equal(await from({}, AGENTS.linux), "https://x.co/v0.10.0/Ghostwand-linux-x64.deb");
  assert.match(await from({}, AGENTS.phone), /releases$/); assert.equal(await from({ for: "appimage" }, AGENTS.mac), "https://x.co/v0.10.0/Ghostwand-linux-x64.AppImage"); assert.match(await from({ for: "toString" }), /releases$/);
  assert.equal(guess(AGENTS.iphone), null);
});
test("notes in one line", () => { assert.equal(summary(""), ""); assert.ok(summary("a ".repeat(200)).length <= 160); });
test("every version with the systems it is finished for", async () => {
  const { body } = await call("/api/releases");
  assert.deepEqual(body.map((r: any) => [r.version, r.systems]), [["0.10.1", []], ["0.10.0", ["mac", "linux"]], ["0.9.0", ["mac", "windows", "linux"]]]);
});
test("anything else is not here", async () => {
  for (const p of ["/", "/api", "/downloads", "/api/update/files/"]) assert.equal((await call(p)).status, 404);
});

test("a website on another address may read the list of versions", async () => {
  const r = await server.fetch(new Request("https://x.co/api/releases"), env);
  assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), "*");
});
