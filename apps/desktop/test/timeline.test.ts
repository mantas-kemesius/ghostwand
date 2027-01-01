import assert from "node:assert/strict";
import { test } from "node:test";
import { looks } from "../shared/diff-image.ts";
import { changedAt, moment, planned, sceneAt, scenes } from "../shared/timeline.ts";
const page = (json: string, end = "</script>") => `<html><head><script type="application/json" data-timeline>${json}${end}`;
test("scenes are read, also half-written", () => {
  assert.deepEqual(planned(page('[{"t":0,"name":"Soup {hot}"},{"t":2.5,"name":"Sp', "")), [{ t: 0, name: "Soup {hot}" }]);
  assert.deepEqual(planned(page('[{"t":"x","name":"a"},{"t":2},7]')), []);
  assert.deepEqual(planned("<html>"), []);
  const l = scenes(page('[{"t":2,"name":"b"},{"t":0.3,"name":"a"},{"t":9,"name":"after the end"}]'), 6);
  assert.deepEqual(l, [{ t: 0, end: 2, name: "a" }, { t: 2, end: 6, name: "b" }]);
});
test("a video without names still has a timeline", () => {
  assert.equal(scenes("<html>", 6).length, 5); assert.equal(scenes("<html>", 6).at(-1)?.end, 6); assert.deepEqual(scenes("<html>"), []);
});
test("a moment belongs to one scene", () => {
  const l = [{ t: 0, end: 1, name: "a" }, { t: 1, end: 5, name: "b" }];
  assert.equal(sceneAt(l, 1), 1); assert.equal(sceneAt(l, 0.9), 0); assert.equal(sceneAt(l, Infinity), 1); assert.equal(sceneAt([], 1), 0);
});
test("the second Claude is writing about", () => {
  assert.equal(moment('{\\"t\\":0,\\"at\\":[1,2]},{\\"t\\":2.8,'), 2.8);
  assert.equal(moment('"t":2.'), null, "a number that is still being written");
  assert.equal(moment(".a{animation:settle .75s cubic-bezier(.2,.8,.2,1) 4.15s both}"), 4.15);
  assert.equal(moment(".a{animation:snap .4s ease 3.5s both,gone 20ms linear 4010ms forwards}"), 4.01);
  assert.equal(moment(".a{animation-delay:250ms}"), 0.25);
  assert.equal(moment(".a{animation:land .45s both}"), 0);
  assert.equal(moment(".a{color:red}"), null);
});
test("naming scenes is no change to the picture", () => assert.deepEqual(looks("<html><head></head>", page('[{"t":0,"name":"a"}]') + "</head>"), []));
test("where in the video a change shows", () => {
  const drawing = (o: any) => `<script type="application/json" id="art">${JSON.stringify({ seconds: 7, items: [{ id: "eye", at: [0, 0], parts: [{ id: "lid", path: "M0", move: [{ t: 1, opacity: 0 }, { t: 1.2, opacity: 1 }, { t: 1.5, opacity: 0 }], ...o.lid }] }, { id: "body", path: "M1", ...o.body }, ...(o.more ?? [])] })}</script>`;
  const at = (o: object, was = {}) => changedAt(drawing(was), drawing(o));
  assert.equal(at({}), null);
  assert.deepEqual(at({ lid: { path: "M2" } }), { from: 1.2, to: 1.5 }, "only there for a moment");
  assert.deepEqual(at({ body: { path: "M2" } }), { from: 0, to: Infinity }, "always there");
  assert.deepEqual(at({ body: { move: [{ t: 3, at: [0, 1] }, { t: 4, at: [0, 5] }] } }, { body: { move: [{ t: 3, at: [0, 1] }, { t: 4, at: [0, 2] }] } }), { from: 4, to: 4 }, "one step of a movement");
  const late = { more: [{ id: "smile", path: "M3", move: [{ t: 3.3, draw: 0 }, { t: 3.7, draw: 1 }] }] };
  assert.deepEqual(at(late), { from: 3.7, to: Infinity }, "new"); assert.deepEqual(at({}, late), { from: 3.7, to: Infinity }, "taken away");
  assert.equal(changedAt("<p>", "<script type=\"application/json\" id=\"art\">{"), null);
});
