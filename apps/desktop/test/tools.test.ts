import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { ImageDoc } from "../shared/diff-image.ts";
import type { Turn } from "../server/tools.ts";

// A stand-in for ElevenLabs: nothing leaves this Mac and no credits are used.
const asked: any[] = [];
const lab = createServer(async (q, r) => {
  const url = q.url ?? "";
  let b = ""; for await (const c of q) b += c;
  if (q.headers["xi-api-key"] !== "good_key_123") { r.writeHead(401); return r.end("{}"); }
  if (url.startsWith("/v2/voices")) return r.end(JSON.stringify({ voices: [{ voice_id: "voiceAAA1", name: "Ada", labels: { accent: "british" } }] }));
  asked.push({ url, ...JSON.parse(b) });
  const say = [...JSON.parse(b).text]; r.end(JSON.stringify({ audio_base64: mp3, alignment: { characters: say, character_start_times_seconds: say.map((_, i) => i * 0.05), character_end_times_seconds: say.map((_, i) => i * 0.05 + 0.05) } }));
});
await new Promise((ok) => lab.listen(0, "127.0.0.1", () => ok(null))); after(() => lab.close());
const data = process.env.GHOSTWAND_DATA = mkdtempSync(join(tmpdir(), "ghostwand-tools-")); process.env.ELEVENLABS_URL = `http://127.0.0.1:${(lab.address() as AddressInfo).port}`; delete process.env.ELEVENLABS_API_KEY;
const { run } = await import("../server/media.ts"), store = await import("../server/store.ts"), brands = await import("../server/brands.ts"), voice = await import("../server/voice.ts"), tools = await import("../server/tools.ts");
const tone = join(data, "t.mp3"); await run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=1", tone]); const mp3 = readFileSync(tone).toString("base64");

const b = brands.save("", { name: "V" }), { id } = store.createImage(b.id, "Talk"), said = (...l: string[]): ImageDoc => ({ kind: "image", title: "t", brand: b.id, sizes: ["story"], options: [{ name: "option-1", html: `<body><script type="application/json" data-sound>${JSON.stringify({ voice: l.map((say, t) => ({ t, say })) })}</script></body>` }] });
store.setReel(id, said("Hello you", "Second line"));
const t = tools.start(id, store.reel(id)), secret = t.url.split("/").at(-1)!, answer = async (m: object): Promise<any> => tools.answer(secret, m), call = async (name: string, a = {}) => (await answer({ id: 1, method: "tools/call", params: { name, arguments: a } })).body.result;

test("a wrong key is refused, a good one is kept for this user only", async () => {
  await assert.rejects(voice.setKey("wrong_key_123"), /does not accept/); assert.equal(voice.ready(), false);
  const env = join(data, ".env"); writeFileSync(env, "OTHER=1\n");
  await voice.setKey("good_key_123"); assert.equal(voice.ready(), true);
  assert.match(readFileSync(env, "utf8"), /OTHER=1/); if (process.platform !== "win32") assert.equal(statSync(env).mode & 0o77, 0); // Windows keeps the folder itself for this user
});
test("each line is paid for once", async () => {
  assert.match((await call("record_voice")).content[0].text, /Recorded 2.*0\.00 Hello {2}0\.30 you/s); assert.equal(asked.length, 2);
  await call("record_voice"); assert.equal(asked.length, 2);
});
test("one line can sound different, and a voice for all of them stays with the product", async () => {
  await call("record_voice", { lines: ["Second line"], stability: 0.9 }); assert.equal(asked.length, 3); assert.equal(asked[2].voice_settings.stability, 0.9); assert.equal(brands.voice(b.id), null);
  await call("record_voice", { voice: "voiceAAA1", voice_name: "Ada" }); assert.equal(asked.length, 5); assert.match(asked[4].url, /voiceAAA1/); assert.equal(brands.get(b.id).voice, "Ada");
});
test("words that are not in the file are not recorded", async () => { const r = await call("record_voice", { lines: ["Something else"] }); assert.equal(r.isError, true); assert.equal(asked.length, 5); });
test("the tools fit the project, and are gone when the turn is over", async () => {
  const names = (await answer({ id: 2, method: "tools/list" })).body.result.tools.map((x: any) => x.name);
  assert.deepEqual(names, ["open_link", "look", "pitch", "critique", "motion", "listen", "voices", "record_voice"]);
  t.end(); assert.equal((await answer({ id: 3, method: "tools/list" })).status, 404);
});
test("movement in words", () => {
  const s = tools.read([0, 0, 0, 0, 0, 0, 0, 0.01, 0.01, 0.2, 0.01, 0, 0, 0, 0, 0, 0, 0], 0.1, 1.8);
  assert.match(s, /comes to rest at 1\.1 s/); assert.match(s, /Nothing moves at the start/); assert.match(s, /at once at 0\.9|at once at 1\.0/);
  assert.match(tools.read([0.01, 0.01], 0.1, 0.2), /still moving at the very end/);
  const run = (...l: [number, number][]) => l.flatMap(([n, m]) => Array(n).fill(m)), p = (...l: [number, number][]) => tools.pace(run(...l), 0.1, run(...l).length / 10);
  assert.deepEqual(p([50, 0.02], [20, 0]), []); assert.deepEqual(p([50, 0.02], [30, 0.001]), []);
  assert.match(p([42, 0.02], [38, 0])[0], /over at 4\.2 s and then nothing moves for 3\.8 s/); assert.match(p([8, 0], [40, 0.02], [15, 0])[0], /before 0\.8 s/); assert.match(p([20, 0.02], [16, 0], [20, 0.02], [15, 0])[0], /still from 2\.0 s to 3\.6 s/); assert.match(p([60, 0.02])[0], /very end/);
});

test("a new design is not finished before the critic is content, and the best round is kept", () => {
  const m = store.createImage(b.id, "Loop"), was = store.reel(m.id), page = (x: string) => store.setReel(m.id, { ...was, options: [{ name: "option-1", html: `<!doctype html><html><head></head><body><h1>${x}</h1></body></html>` }] }), t: Turn = { id: m.id, before: was, about: { id: m.id }, marks: new Map() };
  page("one"); assert.match(tools.unfinished(t), /not shown/);
  t.marks.set("option-1", { mark: 6, tries: 1, best: { mark: 6, html: "one" } }); assert.match(tools.unfinished(t), /6 of 10/);
  page("two"); t.marks.set("option-1", { mark: 5, tries: 3, best: { mark: 7, html: "one" } }); assert.equal(tools.unfinished(t), ""); assert.deepEqual(tools.best(t), [{ name: "option-1", html: "one" }]);
  t.marks.set("option-1", { mark: 8, tries: 2, best: { mark: 8, html: "two" } }); assert.equal(tools.unfinished(t), ""); assert.deepEqual(tools.best(t), []);
  assert.equal(tools.unfinished({ ...t, before: store.reel(m.id), marks: new Map() }), "");
  t.marks.set("option-1", { mark: 8, blocks: "the hand has six fingers", tries: 3, best: { mark: 8, html: "two" } }); assert.match(tools.unfinished(t), /six fingers/);
  t.marks.set("option-1", { mark: 8, tries: 1, best: { mark: 8, html: "two" } });
  mkdirSync(join(store.dir(m.id), "preview"), { recursive: true }); const say = (x: string) => writeFileSync(join(store.dir(m.id), "preview", "option-1.txt"), x);
  say("1:1: “Hi” is cut off; move it"); for (let i = 0; i < 3; i++) assert.match(tools.unfinished(t), /cannot be posted[^]*cut off/);
  assert.equal(tools.unfinished(t), ""); assert.match(tools.left(t), /Design 1, still to fix: “Hi” is cut off\./);
  t.sent?.clear(); t.known = new Map([["option-1", ["1:1: “Hi” is cut off; move it"]]]); assert.equal(tools.unfinished(t), "");
});
