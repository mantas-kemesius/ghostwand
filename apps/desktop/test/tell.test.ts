import assert from "node:assert/strict";
import { test } from "node:test";
import { found, writing } from "../server/tell.ts";
import { gather } from "../shared/steps.ts";
test("what is being written is said in words", () => {
  const head = "<!doctype html>\n<html><head><style>\nh1 { color: red }";
  assert.equal(writing(head), "Choosing type, colors and layout · 3 lines");
  assert.match(writing(`${head}\n@keyframes a { from {`), /^Timing the movement/);
  assert.match(writing(`${head}\n.phone-frame h2 { top: 4px;`), /^Styling “phone frame”/);
  assert.match(writing(`${head}\n.x { a: b } @keyframes snap-in { from {`), /^Timing “snap in”/);
  const body = `${head}</style></head>\n<body><h1>All your <b>health</b> apps</h1>`;
  assert.match(writing(`${body}\n<p>Protein left</p><di`), /^Placing “Protein left”/);
  assert.match(writing(`${body}<div data-asset="burger-plate"><svg><path d="M0`), /^Drawing “burger plate”/);
  assert.match(writing(`${body}<script type="application/json" data-sound>{"bpm":1`), /^Writing the music/);
  assert.match(writing(`${body}<script type="application/json" id="hero">{"items":[{"id":"front_wheel","sh`), /^Building “front wheel”/);
  assert.equal(writing(""), "Starting the page");
});
test("a check says what it found, without the numbers for Claude", () => {
  assert.deepEqual(found("Read", "/x/preview/option-1.txt", "     1\t9:16: “Try it” is cut off\n     2\t1:1: Text is faint"), ["“Try it” is cut off (Story)", "Text is faint (Square)"]);
  assert.deepEqual(found("Read", "/x/preview/option-1.txt", "1\tNo problems found by the automatic check."), ["Nothing cut off, overlapping or too small"]);
  assert.deepEqual(found("mcp__studio__motion", "", "Length 6.00 s.\nMovement each 0.10 s, 0 to 9: 0123\nIt comes to rest at 5.0 s and holds for 1.0 s."), ["Length 6.00 s.", "It comes to rest at 5.0 s and holds for 1.0 s."]);
  assert.deepEqual(found("Read", "/x/preview/option-1.txt", "1\t9:16: Text is faint\n2\t1:1: Text is faint"), ["Text is faint (Story, Square)"]);
  assert.deepEqual(found("mcp__studio__listen", "", "Length 8.20 s, 120 bpm. One beat is 0.500 s.\nBars start at: 0.00, 2.00\nLoudness each half second (dB): -16 -23. Average\nNo problems found."), ["Length 8.20 s, 120 bpm.", "No problems found."]);
  assert.deepEqual(gather([{ id: "a", kind: "proof", design: 1, label: "x", state: "ok", say: ["Fine"] }, { id: "b", kind: "proof", design: 1, label: "x", state: "ok" }])[0].say, ["Fine"]);
  assert.deepEqual(found("Read", "/x/design/option-1.html", "<html>"), []);
});
test("thoughts stay apart, and checks keep what they found and saw", () => {
  const l = gather([{ id: "t1", kind: "thought", label: "Thought for 4 s", state: "ok" }, { id: "t2", kind: "thought", label: "Thought for 4 s", state: "ok" }, { id: "a", kind: "proof", design: 1, label: "x", state: "ok", say: ["Fine"], pics: ["1.jpg"] }, { id: "b", kind: "proof", design: 2, label: "y", state: "ok", say: ["Cut off"], pics: ["2.jpg"] }]);
  assert.equal(l.length, 3); assert.deepEqual(l[2].say, ["Design 1: Fine", "Design 2: Cut off"]); assert.deepEqual(l[2].pics, ["1.jpg", "2.jpg"]);
});
