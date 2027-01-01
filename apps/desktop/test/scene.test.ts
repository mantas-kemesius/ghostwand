import assert from "node:assert/strict";
import { test } from "node:test";
import { partial, scenes, standalone } from "../shared/scene.ts";

test("a scene can be shown while it is being written", () => {
  const s = JSON.stringify({ seconds: 6, items: [{ id: "a", shape: "box" }, { id: "b", parts: [{ shape: "sphere" }] }] });
  let most = 0;
  for (let i = 0; i <= s.length; i++) { const n = partial(s.slice(0, i))?.items?.length ?? 0; assert.ok(n >= most); most = n; }
  assert.equal(most, 2);
});
test("scenes are found in a page, other data is not", () => assert.equal(scenes('<canvas data-scene="h"></canvas><script type="application/json" id="h">{"items":[]}</script><script type="application/json">{"x":1}</script>').length, 1));
test("a kept object brings what it is made of, also when it is a loop", () => {
  const o = { car: { parts: [{ use: "wheel", at: [1, 0, 0] }, { use: "phone" }] }, wheel: { parts: [{ shape: "cylinder" }, { use: "car" }] } }, k = standalone(o, "car");
  assert.deepEqual(k.parts[0], { at: [1, 0, 0], parts: [{ shape: "cylinder" }, { use: "car" }] });
  assert.deepEqual(k.parts[1], { use: "phone" });
});
