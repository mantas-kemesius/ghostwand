import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ImageDoc } from "../shared/diff-image.ts";
import { diffImage, texts } from "../shared/diff-image.ts";
const root = mkdtempSync(join(tmpdir(), "ghostwand-img-"));
mkdirSync(join(root, "df/apps/reels"), { recursive: true }); writeFileSync(join(root, "df/apps/reels/package.json"), "{}");
process.env.GHOSTWAND_DATA = join(root, "data");
const store = await import("../server/store.ts"), brands = await import("../server/brands.ts");
const page = (t: string, css = "") => `<html><head><style>${css}</style></head><body><h1>${t}</h1><p>More</p></body></html>`;
const doc = (...o: [number, string][]): ImageDoc => ({ kind: "image", title: "t", brand: "b", sizes: ["square"], options: o.map(([n, html]) => ({ name: `option-${n}`, html })) });
test("words, not markup", () => assert.deepEqual(texts('<body><h1>Your <b>body</b>&#39;s<br>battery</h1><style>x{}</style><p>A &amp; B</p></body>'), ["Your body's battery", "A & B"]));
test("lines made of spans keep their space", () => assert.deepEqual(texts("<h1><span>Why is your day</span><span>in three apps?</span></h1>"), ["Why is your day in three apps?"]));
test("text and design changes", () => {
  assert.deepEqual(diffImage(doc([1, page("One")]), doc([1, page("Two")])).map((c) => [c.text, c.from, c.to]), [["Design 1: new words", "One", "Two"]]);
  assert.equal(diffImage(doc([1, page("One")]), doc([1, page("One", "h1{color:red}")]))[0].text, "Design 1: new colors");
  assert.deepEqual(diffImage(doc([1, page("A")], [2, page("B")]), doc([2, page("B")], [3, page("C")])).map((c) => c.text), ["Design 2 added", "Removed design 1"]);
});
test("a change says what is different, not only that something is", () => {
  const say = (a: string, b: string) => diffImage(doc([1, a]), doc([1, b]))[0].text;
  assert.equal(say(page("A", "h1{font-size:90px;top:4px}"), page("A", "h1{font-size:99px;top:9px}")), "Design 1: new lettering and layout");
  assert.equal(say(page("A", "h1{color:red}"), page("A", "h1{color:red;animation:in 1s}@keyframes in{from{opacity:0}}")), "Design 1: new motion");
  assert.equal(say('<body><img src="/a.png"></body>', '<body><img src="/b.png"></body>'), "Design 1: new picture");
  assert.equal(say(page("A"), page("A", "h1{opacity:.9}")), "Design 1: small adjustments");
  assert.equal(diffImage(doc(), doc([1, "<body><p>Logo</p><h1>The headline</h1></body>"]))[0].to, "The headline");
});
test("an ad keeps versions, and going back removes later options", () => {
  const { id } = store.createImage("b", "My ad");
  store.setReel(id, doc([1, page("A")], [2, page("B")])); store.snapshot(id, "two", "claude");
  assert.equal(store.reel(id).options.length, 2);
  store.setReel(id, store.version(id, 1));
  assert.equal(store.reel(id).options.length, 0);
});
test("half a page or a strange name is refused", () => { assert.ok(store.checkImage(doc([1, "<body>"])).error); assert.ok(store.checkImage({ ...doc(), options: [{ name: "../x", html: page("a") }] }).error); });
test("brand pictures stay in their folder", () => { const b = brands.save("", { name: "My Brand!", colors: ["#ffffff", "red"] }); assert.deepEqual([b.id, b.colors], ["my-brand", ["#ffffff"]]); assert.deepEqual(brands.addPicture(b.id, "../../a b.PNG", Buffer.from("x")).pictures, ["a-b.png"]); assert.throws(() => brands.addPicture(b.id, "x.html", Buffer.from("x"))); assert.throws(() => brands.dir("../x")); });
test("a page can be shown while it is being written", async () => {
  const { sketch } = await import("../server/claude.ts");
  assert.equal(sketch('{"file_path":"/x/design/option-2.html"'), null);
  assert.deepEqual(sketch('{"file_path":"/x/design/option-2.html","content":"<h1 a=\\"b\\">Hi\\n\\u00'), { option: "option-2", html: '<h1 a="b">Hi\n' });
});

test("a new drawing, a new sound and a new 3D scene are told apart", () => {
  const page = (attr: string, data: string): ImageDoc => ({ kind: "image", title: "", brand: "", sizes: [], options: [{ name: "option-1", html: `<body><canvas data-ink="art"></canvas><script type="application/json" ${attr}>${data}</script></body>` }] });
  for (const [attr, what] of [['id="art"', "drawing"], ["data-sound", "sound"], ['id="hero"', "3D scene"]]) assert.deepEqual(diffImage(page(attr, "{}"), page(attr, '{"a":1}'))[0].did, [what]);
});
