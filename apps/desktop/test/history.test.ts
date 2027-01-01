import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
const root = mkdtempSync(join(tmpdir(), "ghostwand-history-")), df = join(root, "df/apps/reels");
mkdirSync(join(df, "reels"), { recursive: true }); writeFileSync(join(df, "package.json"), "{}");
process.env.GHOSTWAND_DATA = join(root, "data");
const store = await import("../server/store.ts");
test("a version remembers which one it was made from, also after going back", () => {
  const { id } = store.createImage("x", "Video");
  store.snapshot(id, "two", "you");
  store.setMeta(id, { current: 1 }); // undo
  const m = store.snapshot(id, "three", "you");
  assert.equal(m.current, 3); assert.equal(m.versions.at(-1)?.from, 1);
  assert.equal(store.reel(id).kind, "image");
});
