import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";

const root = mkdtempSync(join(tmpdir(), "ghostwand-exports-"));
process.env.GHOSTWAND_DATA = join(root, "data"); const downloads = process.env.GHOSTWAND_EXPORTS = join(root, "Downloads/Ghostwand");
const store = await import("../server/store.ts"), brands = await import("../server/brands.ts");

test("titles become safe file names", () => {
  assert.equal(store.fileName('  ../a/b: "50% off"?  '), "a b 50% off");
  assert.equal(store.fileName("Šokoladas ☕"), "Šokoladas ☕"); assert.equal(store.fileName("///"), "Project");
});
test("each project gets its own folder and keeps it", async () => {
  const b = brands.none().id, one = store.createImage(b, "Robot car").id, two = store.createImage(b, "Robot car").id;
  const a = await store.exportDir(one);
  assert.equal(a, join(downloads, "Robot car"));
  assert.equal(await store.exportDir(two), join(downloads, "Robot car 2"));
  store.setMeta(one, { title: "Another name" });
  assert.equal(await store.exportDir(one), a);
});
test("a folder of the user's with the same name is left alone", async () => {
  mkdirSync(join(downloads, "Cats"), { recursive: true });
  assert.match(await store.exportDir(store.createImage(brands.none().id, "Cats").id), /Cats 2$/);
});
test("exports are listed newest first and outlive the project", async () => {
  const { id } = store.createImage(brands.none().id, "Dogs"), d = await store.exportDir(id), f = (n: string) => { const p = join(d, n); writeFileSync(p, ""); return p; };
  store.addMade(id, [{ file: f("a.mp4"), label: "Version 1" }]); store.addMade(id, [{ file: f("b.mp4"), label: "Version 2" }, { file: f("b.png") }]); store.addMade(id, [{ file: f("a.mp4"), label: "Version 1" }]);
  assert.deepEqual(store.made(id).map((m) => basename(m.file)), ["a.mp4", "b.png", "b.mp4"]);
  store.remove(id);
  assert.ok(existsSync(join(d, "a.mp4")));
});
test("without a product there is a stand-in, made once", () => { assert.equal(brands.none().id, brands.none().id); assert.equal(brands.list().filter((b) => b.id === "no-product").length, 1); });
