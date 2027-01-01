// The sound of a design, played from its data (shared/sound.ts) with the recorded voice and the app's effects.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { HITS, lines, readSound, render, report as describe, unwav, wav } from "../shared/sound.ts";
import { APP } from "./config.ts";
import * as store from "./store.ts";
import type { Sound } from "../shared/sound.ts";

let effects: Record<string, Float32Array> | undefined;
const fx = () => (effects ??= Object.fromEntries(HITS.map((n) => [n, unwav(readFileSync(join(APP, "web/sfx", `${n}.wav`)))])));
const read: Map<string, Float32Array> = new Map(); // a recording never changes under its name
function takes(id: string, s: Sound) {
  const all = store.voices(id), out: Record<string, Float32Array> = {}, durations: Record<string, number> = {};
  for (const { say } of lines(s)) {
    const t = all[say], f = t && join(store.dir(id), "voice", t.file);
    if (!t) continue;
    try { const x = read.get(f) ?? unwav(readFileSync(f)); read.set(f, x); out[say] = x; durations[say] = t.duration; } catch { /* not there any more: silent, and reported */ }
    if (read.size > 60) read.delete(read.keys().next().value!);
  }
  return { effects: fx(), takes: out, durations };
}
let last: { key: string; bytes?: Buffer } = { key: "" }; // pressing Play twice plays the same
/** The finished sound as a WAV file, or null for a design without any. */
export function play(id: string, html: string, seconds: number) {
  const s = readSound(html);
  if (!s || s.error || !(seconds > 0)) return null;
  const t = takes(id, s), key = JSON.stringify([id, s, seconds, lines(s).map((l) => store.voices(id)[l.say]?.file)]);
  if (last.key !== key) last = { key, bytes: Buffer.from(wav(render(s, Math.min(60, seconds), t))) };
  return last.bytes;
}
export const report = (id: string, html: string, seconds: number) => { const s = readSound(html); return describe(s, seconds, s && !s.error ? takes(id, s) : {}); };
export { lines, readSound };
