import assert from "node:assert/strict";
import { test } from "node:test";
import { explain } from "../server/claude.ts";
import { share } from "../shared/retype.ts";
import { doing, gather } from "../shared/steps.ts";
import type { Step } from "../shared/steps.ts";
const s = (label: string, x: Partial<Step> = {}): Step => ({ id: label, label, state: "ok", ...x });
test("right now is one clear line", () => {
  assert.equal(doing({ state: "working", steps: [], text: "" }), "Starting Claude");
  assert.equal(doing({ state: "working", steps: [s("Drawing design 1", { state: "on" })] }), "Drawing design 1");
  assert.equal(doing({ state: "working", steps: [s("Drawing design 1")] }), "Thinking");
  assert.equal(doing({ state: "done", steps: [] }), "");
});
test("steps that belong together are one line", () => {
  const l = gather([s("Design 1 added", { design: 1, did: [], fresh: true }), s("a", { design: 1, did: ["colors"] }), s("b", { design: 2, did: ["colors"] }), s("c", { design: 2, did: ["layout", "colors"] }), s("x", { kind: "proof", design: 2 }), s("y", { kind: "proof", design: 1 })]);
  assert.deepEqual(l.map((x) => x.label), ["Design 1 added", "Design 2: new colors and layout", "Checked design 1 and 2"]);
  assert.deepEqual(gather([s("Design 1: design"), s("Design 1: design")]).map((x) => x.label), ["Design 1: small adjustments"]);
  assert.equal(gather([s("Cut", { note: true }), s("Cut", { note: true })]).length, 2, "what Claude says is never merged");
});
test("errors are explained in plain words", () => {
  assert.equal(explain("API Error: 529 Overloaded").kind, "busy");
  const l = explain("Claude usage limit reached. Your limit will reset at 7pm.");
  assert.equal(l.kind, "limit"); assert.match(l.error, /works again at 7pm/);
  assert.equal(explain("Invalid API key · Please run /login").kind, "setup");
  const o = explain("TypeError: x is not a function"); assert.equal(o.kind, "other"); assert.doesNotMatch(o.error, /TypeError/); assert.match(o.detail, /TypeError/);
});
test("retyped words keep the styling of the words they replace", () => {
  assert.deepEqual(share([["Get", "your"], ["drone"], ["off"]], ["Get", "your", "robot", "off"]), [["Get", "your"], ["robot"], ["off"]]);
  assert.deepEqual(share([["Push"], ["or", "rest?"]], ["Push", "or", "really", "rest?"]), [["Push"], ["or", "really", "rest?"]]);
  assert.deepEqual(share([["One"], ["two"]], []), [[], []]);
});
