import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ImageDoc } from "../shared/diff-image.ts";
const root = mkdtempSync(join(tmpdir(), "ghostwand-taste-"));
mkdirSync(join(root, "df/apps/reels"), { recursive: true }); writeFileSync(join(root, "df/apps/reels/package.json"), "{}");
process.env.GHOSTWAND_DATA = join(root, "data");
const store = await import("../server/store.ts"), brands = await import("../server/brands.ts"), taste = await import("../server/taste.ts");
const page = (t: string) => `<html><head></head><body><h1>${t}</h1></body></html>`;
const doc = (...o: string[]): ImageDoc => ({ kind: "image", title: "t", brand: "acme", sizes: ["square"], options: o.map((t, i) => ({ name: `option-${i + 1}`, html: page(t) })) });
brands.save("", { name: "Acme" });
const { id } = store.createImage("acme", "Ad", true);
store.setReel(id, doc("Good one", "Bad one"));
test("an export stays marked until the design changes", () => {
  store.markExported(id, ["option-1"]);
  assert.equal(store.exported(store.meta(id))["option-1"].state, "same");
  assert.equal(store.exported(store.meta(id))["option-2"], undefined);
  store.setReel(id, doc("Good one!", "Bad one"));
  assert.equal(store.exported(store.meta(id))["option-1"].state, "changed");
  store.setReel(id, doc("Good one", "Bad one"));
  assert.equal(store.exported(store.meta(id))["option-1"].state, "same");
});
test("opinions reach the designer, can be taken back, and end when the design changes", () => {
  mkdirSync(join(store.dir(id), "preview"), { recursive: true }); writeFileSync(join(store.dir(id), "preview/option-1.png"), "x");
  taste.rate(id, "option-1", true); taste.rate(id, "option-2", false, "Too busy");
  const b = taste.brief("acme");
  assert.match(b, /liked[\s\S]*“Good one”/); assert.match(b, /“Bad one”: Too busy/); assert.match(b, /liked[\\/].*\.png/);
  assert.equal(store.marks(store.meta(id))["option-2"].why, "Too busy");
  store.setReel(id, doc("Good one", "Better"));
  assert.deepEqual(Object.keys(store.marks(store.meta(id))), ["option-1"]);
  taste.rate(id, "option-1", null);
  assert.equal(taste.list("acme").length, 1);
  taste.forget("acme", taste.list("acme")[0].key);
  assert.equal(taste.brief("acme"), "");
});
test("admired ads are kept apart from product pictures", () => {
  const b = brands.addPicture("acme", "ad.png", Buffer.from("x"), true);
  assert.deepEqual([b.pictures, b.inspiration], [[], ["ad.png"]]);
  assert.match(taste.brief("acme"), /inspiration[\\/]ad\.png/);
  assert.deepEqual(brands.removePicture("acme", "ad.png", true).inspiration, []);
});
test("saved drawings are kept under their own name, and only drawings", () => {
  const svg = '<svg data-asset="Home screen" viewBox="0 0 1 1"></svg>';
  brands.addDrawing("acme", "Home screen", svg);
  assert.deepEqual(brands.addDrawing("acme", "Home screen", svg).drawings, ["home-screen-2.2d.html", "home-screen.2d.html"]);
  assert.deepEqual(brands.get("acme").pictures, []);
  assert.deepEqual(brands.removePicture("acme", "home-screen-2.2d.html").drawings, ["home-screen.2d.html"]);
  for (const x of ["<svg></svg>", '<div data-asset="x"><script>1</script></div>', '<div data-asset="x" onclick="a()"></div>']) assert.throws(() => brands.addDrawing("acme", "x", x));
});
test("every typeface file is there", () => {
  const css = readFileSync(new URL("../web/fonts/fonts.css", import.meta.url), "utf8"), files = [...css.matchAll(/url\(\/design\/fonts\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(files.length > 15); for (const f of files) assert.ok(existsSync(new URL(`../web/fonts/${f}`, import.meta.url)), f);
});
