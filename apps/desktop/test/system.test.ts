import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

process.env.GHOSTWAND_DATA = mkdtempSync(join(tmpdir(), "ghostwand-system-"));
const { claudeAt, rulePath, slashes, swap, textFile } = await import("../server/system.ts"), { sayPlainly, wordsAt } = await import("../server/plain-voice.ts"), store = await import("../server/store.ts"), { probe } = await import("../server/media.ts");

test("on Windows claude is found as a program, and behind npm's claude.cmd", () => {
  const d = mkdtempSync(join(tmpdir(), "ghostwand-path-")), at = (n: string) => join(d, n), npm = at("npm"), pack = join(npm, "node_modules/@anthropic-ai/claude-code"), PATH = [at("nothing"), npm].join(delimiter);
  mkdirSync(join(pack, "bin"), { recursive: true }); writeFileSync(join(npm, "claude.cmd"), "");
  assert.equal(claudeAt({ PATH }, true).cmd, "claude", "a claude.cmd with nothing behind it is never started");
  writeFileSync(join(pack, "package.json"), JSON.stringify({ bin: { claude: "bin/claude.exe" } })); writeFileSync(join(pack, "bin/claude.exe"), "");
  assert.equal(claudeAt({ PATH }, true).cmd, join(pack, "bin/claude.exe"));
  assert.equal(claudeAt({ Path: PATH }, true).cmd, join(pack, "bin/claude.exe"), "Windows may call it Path");
  writeFileSync(join(pack, "package.json"), JSON.stringify({ bin: "cli.js" })); writeFileSync(join(pack, "cli.js"), "");
  assert.deepEqual(claudeAt({ PATH }, true), { cmd: process.execPath, first: [join(pack, "cli.js")], env: { ELECTRON_RUN_AS_NODE: "1" } });
  mkdirSync(at("own")); writeFileSync(at("own/claude.exe"), "");
  assert.equal(claudeAt({ PATH: [at("own"), PATH].join(delimiter) }, true).cmd, at("own/claude.exe"));
  assert.equal(claudeAt({ PATH }, false).cmd, "claude");
});
test("Windows paths in Claude's rules and in what it looked at", () => {
  assert.equal(rulePath("C:\\Users\\Ana B\\reels\\.env", true), "/c/Users/Ana B/reels/.env");
  assert.equal(rulePath("/Users/ana/x", false), "/Users/ana/x");
  assert.equal(slashes("C:\\r\\x\\preview\\option-1.txt", true), "C:/r/x/preview/option-1.txt"); assert.equal(slashes(undefined, true), "");
});
test("long instructions go through a file that is gone afterwards", () => {
  const t = textFile("x".repeat(60_000)); assert.equal(readFileSync(t.path, "utf8").length, 60_000); t.done(); assert.ok(!existsSync(t.path));
});
test("a finished file takes the place of the old one", () => {
  const d = mkdtempSync(join(tmpdir(), "ghostwand-swap-")), a = join(d, "a"), b = join(d, "b"); writeFileSync(a, "new"); writeFileSync(b, "old");
  swap(a, b); assert.equal(readFileSync(b, "utf8"), "new"); assert.throws(() => swap(a, b), /ENOENT/);
});
test("titles Windows would refuse", () => {
  assert.equal(store.fileName("Wait for it..."), "Wait for it"); assert.equal(store.fileName("con"), "con project"); assert.equal(store.fileName("Contact"), "Contact"); assert.equal(store.fileName("..."), "Project");
});
test("word times from Windows", () => {
  const w = wordsAt("Stop. Drink water!", "AT 0 120\r\nAT 6 900\r\nAT 12 1300\r\n", 2);
  assert.deepEqual(w, [{ text: "Stop.", start: 0.12, end: 0.9 }, { text: "Drink", start: 0.9, end: 1.3 }, { text: "water!", start: 1.3, end: 2 }]);
  assert.equal(wordsAt("Stop. Drink", "AT 0 120", 2), null);
});
// A build server may have no voice at all. The Mac's and Windows' always come along.
test("the computer's own voice speaks", { skip: process.platform === "linux" && !process.env.GHOSTWAND_VOICE }, async () => {
  const wav = join(mkdtempSync(join(tmpdir(), "ghostwand-say-")), "a.wav"), say = "Drink water; $(echo no) \"now\"";
  const times = await sayPlainly(say, wav, "en-US", 1), seconds = Number((await probe(wav)).format.duration);
  assert.ok(seconds > 0.5 && seconds < 8, `${seconds}`);
  const w = await times(seconds); if (process.platform === "win32") assert.deepEqual(w?.map((x) => x.text), say.split(" "));
});
