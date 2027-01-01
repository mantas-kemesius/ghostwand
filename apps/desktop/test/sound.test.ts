import assert from "node:assert/strict";
import { test } from "node:test";
import { pitch, readSound, render, report, score, unwav, wav } from "../shared/sound.ts";

const page = (s: object) => `<body><p>x</p><script type="application/json" data-sound>${JSON.stringify(s)}</script></body>`;
test("notes have the right pitch", () => { assert.equal(pitch("A4"), 440); assert.ok(Math.abs(pitch("C4")! - 261.63) < 0.01); assert.equal(pitch("Bb3"), pitch("A#3")); assert.equal(pitch("H2"), null); });
test("sound is found in a page, and mistakes are explained", () => {
  assert.equal(readSound("<body></body>"), null);
  assert.equal(readSound(page({ bpm: 90 }))?.bpm, 90);
  assert.match(readSound('<script type="application/json" data-sound>{x</script>')?.error ?? "", /JSON/);
  assert.match(score({ tracks: [{ sound: "tuba", notes: "C4" }] }, 2).issues[0], /tuba/);
});
test("patterns repeat, rest and hold on the beat", () => {
  const { notes } = score({ bpm: 120, tracks: [{ sound: "keys", step: 1, notes: "C4 - . E4+G4" }] }, 4);
  assert.deepEqual(notes.map((n) => n.t), [0, 1.5, 1.5, 2, 3.5, 3.5]);
  assert.ok(notes[0].hold > 0.9 && notes[1].hold < 0.5);
});
test("what is played is the same each time, never too loud, and survives being a file", () => {
  const s = { bpm: 120, volume: 2, tracks: [{ sound: "kick", step: 1, notes: "x", volume: 2 }, { sound: "snare", step: 1, notes: ". x", volume: 2 }, { sound: "strings", step: 4, notes: "C3+E3+G3" }] }, a = render(s, 2), b = render(s, 2);
  assert.deepEqual(a.L.slice(0, 9000), b.L.slice(0, 9000));
  assert.ok(a.L.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.9));
  const back = unwav(wav(a)); assert.equal(back.length, 96000); assert.ok(Math.abs(back[5000] - a.L[5000]) < 0.001);
});
test("music makes room for the voice, and a line that is cut off is reported", () => {
  const s = { bpm: 60, fade: 0, tracks: [{ sound: "sine", step: 4, notes: "A3", room: 0 }], voice: [{ t: 1, say: "Hi" }] }, takes = { Hi: new Float32Array(48000) }, loud = (x: { L: Float32Array }, a: number) => Math.max(...x.L.slice(a * 48000, a * 48000 + 4800).map(Math.abs));
  const x = render(s, 3.5, { takes }); assert.ok(loud(x, 1.5) < loud(x, 0.3) * 0.5);
  assert.match(report(s, 1.5, { takes, durations: { Hi: 1 } }), /cut off/);
});
