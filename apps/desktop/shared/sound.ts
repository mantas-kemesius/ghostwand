// Music and effects made from arithmetic. Claude writes the notes as data; this plays them, the same in the preview and the film.
// In a design: <script type="application/json" data-sound>{"bpm":112,"tracks":[…],"hits":[…],"voice":[…]}</script>

/** What Claude wrote in the page. Nothing in it is certain, so every value is checked where it is used. */
export type Sound = { bpm?: number; volume?: number; fade?: number; duck?: number; tracks?: unknown; hits?: unknown; voice?: unknown; error?: string };
type Note = { t: number; hold: number; f: number; sound: string; gain: number; pan: number; room: number; echo: number; bright: number; beat: number };
type Tone = { tail: number; play: (t: number, f: number, p: number, h: number) => number };
type Drum = { long: number; high?: boolean; play: (t: number, n: () => number) => number };
/** Recorded sound as one channel at 48 kHz: effects by name, lines by the words said. */
export type Recorded = { effects?: Record<string, Float32Array>; takes?: Record<string, Float32Array> };

export const RATE = 48000;
export const HITS = ["whoosh", "pop", "click", "ding", "riser", "boom", "shutter"];
const TAU = Math.PI * 2, clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** Noise that is the same every time. */
const noise = (seed: number) => { let s = seed || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1; };
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "C#4" → 277.18 */
export function pitch(name: string) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  return m ? 440 * 2 ** ((PITCH[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) + 1) * 12 - 69) / 12) : null;
}

/** Each gives one sample: t seconds since the start, f the pitch, p a running phase in turns, hold the seconds it is held. */
const saw = (p: number, f: number) => { let s = 0; const top = Math.min(14, Math.floor(9000 / f)); for (let k = 1; k <= top; k++) s += Math.sin(TAU * p * k) / k; return s * 0.55; };
const env = (t: number, hold: number, a: number, r: number) => (t < a ? t / a : t < hold ? 1 : Math.max(0, 1 - (t - hold) / r));
const TONES: Record<string, Tone> = {
  sine: { tail: 0.15, play: (t, f, p, h) => Math.sin(TAU * p) * env(t, h, 0.01, 0.15) },
  keys: { tail: 0.5, play: (t, f, p, h) => (Math.sin(TAU * p + 1.4 * Math.exp(-t * 5) * Math.sin(TAU * p * 2)) + 0.25 * Math.sin(TAU * p * 4) * Math.exp(-t * 9)) * Math.exp(-t * 1.7) * env(t, h, 0.004, 0.5) },
  pluck: { tail: 0.6, play: (t, f, p) => { let s = 0; for (let k = 1; k <= 8 && k * f < 12000; k++) s += (Math.sin(TAU * p * k) / k) * Math.exp(-t * (3 + k * 1.9)); return s * 0.8 * Math.min(1, t * 700); } },
  bell: { tail: 1.6, play: (t, f, p) => (Math.sin(TAU * p) * Math.exp(-t * 2.2) + 0.5 * Math.sin(TAU * p * 2.76) * Math.exp(-t * 3.6) + 0.22 * Math.sin(TAU * p * 5.4) * Math.exp(-t * 6)) * 0.7 * Math.min(1, t * 900) },
  bass: { tail: 0.12, play: (t, f, p, h) => (Math.sin(TAU * p) + 0.35 * Math.sin(TAU * p * 2) * Math.exp(-t * 6) + 0.18 * Math.sin(TAU * p * 3) * Math.exp(-t * 10)) * env(t, h, 0.006, 0.12) * (0.65 + 0.35 * Math.exp(-t * 4)) },
  pad: { tail: 0.9, play: (t, f, p, h) => { let s = 0; for (const d of [0.996, 1, 1.0043]) for (let k = 1; k <= 5 && k * f < 5000; k++) s += Math.sin(TAU * p * d * k + d * 40) / (k * k); return s * 0.3 * env(t, h, Math.min(0.5, h * 0.4), 0.9); } },
  strings: { tail: 0.5, play: (t, f, p, h) => { const v = 0.0025 * Math.sin(TAU * 5.2 * t) * Math.min(1, t * 2); return (saw(p + v * f * 0.05, Math.max(f, 700)) + saw(p * 1.003, Math.max(f, 700))) * 0.4 * env(t, h, Math.min(0.18, h * 0.4), 0.5); } },
  lead: { tail: 0.15, play: (t, f, p, h) => saw(p, f) * (0.5 + 0.5 * Math.exp(-t * 5)) * env(t, h, 0.008, 0.15) },
};
const DRUMS: Record<string, Drum> = {
  kick: { long: 0.42, play: (t) => Math.sin(TAU * (48 * t + 5.2 * (1 - Math.exp(-t * 34)))) * Math.exp(-t * 8.5) * Math.min(1, t * 1500) * 1.15 },
  snare: { long: 0.26, play: (t, n) => (n() * Math.exp(-t * 19) * 0.75 + Math.sin(TAU * 188 * t) * Math.exp(-t * 26) * 0.7) },
  clap: { long: 0.24, play: (t, n) => n() * (Math.exp(-t * 24) * 0.6 + [0, 0.011, 0.023].reduce((s, d) => s + (t >= d ? Math.exp(-(t - d) * 190) : 0), 0) * 0.6) * 0.8, high: true },
  hat: { long: 0.07, play: (t, n) => n() * Math.exp(-t * 75) * 0.5, high: true },
  openhat: { long: 0.35, play: (t, n) => n() * Math.exp(-t * 11) * 0.38, high: true },
  shaker: { long: 0.1, play: (t, n) => n() * Math.sin(Math.PI * Math.min(1, t / 0.1)) * 0.3, high: true },
  tom: { long: 0.4, play: (t) => Math.sin(TAU * (92 * t + 2.2 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 8) },
  tick: { long: 0.04, play: (t) => Math.sin(TAU * 2100 * t) * Math.exp(-t * 130) * 0.5 },
};
export const INSTRUMENTS = [...Object.keys(TONES), ...Object.keys(DRUMS)];

/** The sound written in a page, or null. Broken data gives {error}. */
export function readSound(html: unknown): Sound | null {
  const m = /<script\b(?=[^>]*\bdata-sound\b)[^>]*>([\s\S]*?)<\/script>/i.exec(String(html));
  if (!m) return null;
  try { const s = JSON.parse(m[1]); return s && typeof s === "object" && !Array.isArray(s) ? s : { error: "The sound is not an object" }; } catch (e) { return { error: `The sound is not valid JSON: ${(e as Error).message}` }; }
}
export const lines = (s: Sound | null | undefined) => list(s?.voice).map((v) => ({ t: num(v.t, 0, 60, 0), say: String(v.say ?? "").replace(/\s+/g, " ").trim().slice(0, 1000), volume: num(v.volume, 0, 2, 1) })).filter((v) => v.say);

/** Notes with their times in seconds, and what is wrong with the data. Notes read left to right, one per step: "C4", a chord "C4+E4+G4", "x" for a drum, "." for silence, "-" to hold, "|" only for the eye; "!" after a note makes it louder. */
export function score(s: Sound, seconds: number) {
  const issues: string[] = [], say = (t: string) => { if (issues.length < 8 && !issues.includes(t)) issues.push(t); }, notes: Note[] = [], beat = 60 / num(s.bpm, 40, 220, 110);
  list(s.tracks).slice(0, 16).forEach((k, n) => {
    const name = `Track ${n + 1}`, drum = DRUMS[k.sound];
    if (!drum && !TONES[k.sound]) return say(`${name}: "${k.sound}" is not an instrument. Use ${INSTRUMENTS.join(", ")}`);
    const step = num(k.step, 0.0625, 16, 0.5) * beat, tokens = String(k.notes ?? "").split(/\s+/).filter((x) => x && x !== "|"), from = num(k.from, 0, 1000, 0) * beat, to = Math.min(seconds, k.to === undefined ? seconds : num(k.to, 0, 1000, 0) * beat);
    if (!tokens.length) return say(`${name} (${k.sound}) has no notes`);
    for (let i = 0, last: Note[] = []; from + i * step < to - 0.001 && notes.length < 6000; i++) {
      const x = tokens[i % tokens.length], t = from + i * step;
      if (k.once === true && i >= tokens.length) break;
      if (x === ".") { last = []; continue; }
      if (x === "-") { for (const l of last) l.hold += step; continue; }
      const loud = x.endsWith("!") ? 1.35 : 1, names = x.replace(/!$/, "").split("+");
      last = [];
      for (const q of names) {
        const f = drum ? 1 : pitch(q);
        if (!f) { say(`${name}: "${q}" is not a note. Write notes like C4, F#3 or Bb2`); continue; }
        const o = { t: t + (i % 2 ? num(k.swing, 0, 0.6, 0) * step : 0), hold: step * 0.96, f, sound: k.sound, gain: num(k.volume, 0, 2, 0.6) * loud / Math.sqrt(names.length), pan: num(k.pan, -1, 1, 0), room: num(k.room, 0, 1, drum ? 0.08 : 0.25), echo: num(k.echo, 0, 1, 0), bright: num(k.bright, 0, 1, 1), beat };
        notes.push(o); last.push(o);
      }
    }
  });
  const hits = list(s.hits).slice(0, 80).flatMap((h) => { if (!HITS.includes(h.sound)) { say(`"${h.sound}" is not an effect. Use ${HITS.join(", ")}`); return []; } const t = num(h.t, -5, 60, 0); if (t >= seconds) say(`The effect ${h.sound} at ${t} s is after the end`); return [{ t, sound: h.sound, volume: num(h.volume, 0, 2, 0.5), pan: num(h.pan, -1, 1, 0) }]; });
  return { notes, hits, voice: lines(s), issues, beat };
}

/** Plays it all. `effects` and `takes` hold recorded sound as one channel at 48 kHz: by effect name, and by the words said. */
export function render(s: Sound, seconds: number, { effects = {}, takes = {} }: Recorded = {}) {
  const n = Math.max(1, Math.round(seconds * RATE)), L = new Float32Array(n), R = new Float32Array(n), wet = new Float32Array(n), { notes, hits, voice } = score(s, seconds);
  const rnd = noise(90001);
  for (const o of notes) {
    const drum = DRUMS[o.sound], tone = TONES[o.sound], long = drum ? drum.long : o.hold + tone.tail, a = Math.round(o.t * RATE), len = Math.min(n - a, Math.round(long * RATE)), gl = o.gain * Math.min(1, 1 - o.pan) * 0.5, gr = o.gain * Math.min(1, 1 + o.pan) * 0.5, echo = Math.round(o.beat * 0.75 * RATE);
    const soft = o.bright < 1 ? 1 - Math.exp((-TAU * (250 * 40 ** o.bright)) / RATE) : 1;
    let low = 0, was = 0, hp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / RATE, end = Math.min(1, (len - i) / 200);
      let v = drum ? drum.play(t, rnd) : tone.play(t, o.f, o.f * t, o.hold);
      if (drum?.high) { hp = 0.62 * (hp + v - was); was = v; v = hp * 1.5; } // leaves only the high part
      if (soft < 1) v = low += (v - low) * soft;
      v *= end;
      L[a + i] += v * gl; R[a + i] += v * gr; wet[a + i] += v * o.room * o.gain * 0.5;
      if (o.echo) for (let k = 1, g = o.echo * 0.6; k <= 3; k++, g *= 0.5) { const j = a + i + echo * k; if (j < n) { (k % 2 ? R : L)[j] += v * g * o.gain * 0.5; } }
    }
  }
  // A small room: four echoes that feed each other, one ear a little later than the other.
  const taps = [1557, 1867, 2293, 2617].map((d) => ({ b: new Float32Array(d), i: 0, l: 0 }));
  for (let i = 0; i < n; i++) {
    let sum = 0; const out = taps.map((q) => q.b[q.i]); const all = out.reduce((x, y) => x + y, 0) * 0.5;
    taps.forEach((q, k) => { q.l += (out[k] - all - q.l) * 0.55; q.b[q.i] = wet[i] + q.l * 0.83; q.i = (q.i + 1) % q.b.length; sum += out[k]; });
    L[i] += (out[0] + out[2]) * 0.4; R[i] += (out[1] + out[3]) * 0.4;
  }
  // The music makes room for the voice.
  const spoken = voice.flatMap((v) => (takes[v.say] ? [{ ...v, x: takes[v.say], a: Math.round(v.t * RATE) }] : []));
  if (spoken.length) {
    const ramp = 0.18 * RATE, low = num(s.duck, 0, 1, 0.32);
    for (let i = 0; i < n; i++) { let g = 1; for (const v of spoken) { const d = i < v.a ? v.a - i : i > v.a + v.x.length ? i - v.a - v.x.length : 0; if (d < ramp) g = Math.min(g, low + (1 - low) * (d / ramp)); } L[i] *= g; R[i] *= g; }
  }
  const put = (x: Float32Array, at: number, gain: number, pan: number) => { const a = Math.round(at * RATE); for (let i = Math.max(0, -a); i < x.length && a + i < n; i++) { L[a + i] += x[i] * gain * Math.min(1, 1 - pan); R[a + i] += x[i] * gain * Math.min(1, 1 + pan); } };
  for (const h of hits) if (effects[h.sound]) put(effects[h.sound], h.t, h.volume * 0.7, h.pan);
  for (const v of spoken) put(v.x, v.t, v.volume, 0);
  // Ends softly, and never louder than a phone can play.
  const all = num(s.volume, 0, 2, 1), fade = Math.min(n, Math.round(num(s.fade, 0, 5, 0.6) * RATE));
  let top = 0;
  for (let i = 0; i < n; i++) { const g = all * Math.min(1, i / 240, (n - i) / Math.max(1, fade)); L[i] *= g; R[i] *= g; top = Math.max(top, Math.abs(L[i]), Math.abs(R[i])); }
  const k = top > 0.89 ? 0.89 / top : 1;
  if (k < 1) for (let i = 0; i < n; i++) { L[i] *= k; R[i] *= k; }
  return { L, R };
}

/** Two channels as a WAV file. */
export function wav({ L, R }: { L: Float32Array; R: Float32Array }) {
  const b = new DataView(new ArrayBuffer(44 + L.length * 4)), w = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); b.setUint32(4, 36 + L.length * 4, true); w(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); w(36, "data"); b.setUint32(40, L.length * 4, true);
  for (let i = 0; i < L.length; i++) { b.setInt16(44 + i * 4, clamp(L[i], -1, 1) * 32767, true); b.setInt16(46 + i * 4, clamp(R[i], -1, 1) * 32767, true); }
  return new Uint8Array(b.buffer);
}
/** One channel out of a 16-bit WAV file at 48 kHz. */
export function unwav(buf: Uint8Array) {
  const b = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let o = 12, ch = 1;
  while (o + 8 <= b.byteLength) {
    const id = String.fromCharCode(b.getUint8(o), b.getUint8(o + 1), b.getUint8(o + 2), b.getUint8(o + 3)), len = b.getUint32(o + 4, true);
    if (id === "fmt ") ch = b.getUint16(o + 10, true);
    if (id === "data") { const n = Math.floor(Math.min(len, b.byteLength - o - 8) / 2 / ch), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.getInt16(o + 8 + i * 2 * ch, true) / 32768; return x; }
    o += 8 + len + (len % 2);
  }
  return new Float32Array(0);
}

/** What Claude reads instead of hearing: where the beats fall, how loud each part is, and what collides. */
export function report(s: Sound | null, seconds: number, { effects = {}, takes = {}, durations = {} }: Recorded & { durations?: Record<string, number> } = {}) {
  if (s?.error) return s.error;
  if (!s) return "This design has no sound yet.";
  const { notes, hits, voice, issues, beat } = score(s, seconds), { L, R } = render(s, seconds, { effects, takes }), out: string[] = [], half = RATE / 2;
  const level: number[] = []; for (let i = 0; i < L.length; i += half) { let q = 0; const e = Math.min(L.length, i + half); for (let j = i; j < e; j++) q += L[j] * L[j] + R[j] * R[j]; level.push(10 * Math.log10(q / (2 * (e - i)) + 1e-9)); }
  const total = 10 * Math.log10(level.reduce((a, d) => a + 10 ** (d / 10), 0) / level.length);
  out.push(`Length ${seconds.toFixed(2)} s, ${Math.round(60 / beat)} bpm. One beat is ${beat.toFixed(3)} s, one bar of four ${(beat * 4).toFixed(3)} s.`, `Bars start at: ${Array.from({ length: Math.min(24, Math.floor(seconds / (beat * 4)) + 1) }, (_, i) => (i * beat * 4).toFixed(2)).join(", ")} s`);
  out.push(`${notes.length} notes, ${hits.length} effects${hits.length ? `: ${hits.map((h) => `${h.sound} ${h.t.toFixed(2)}`).join(", ")}` : ""}`);
  out.push(`Loudness each half second (dB): ${level.map((d) => Math.round(Math.max(-60, d))).join(" ")}. Average ${total.toFixed(0)} dB; -20 to -14 is right for a social video.`);
  voice.forEach((v, i) => {
    const d = durations[v.say], next = voice[i + 1];
    out.push(`Voice ${v.t.toFixed(2)}–${d ? (v.t + d).toFixed(2) : "?"} s: “${v.say.slice(0, 70)}”${d ? "" : " (not recorded yet)"}`);
    if (d && v.t + d > seconds) issues.push(`The voice line “${v.say.slice(0, 40)}” is cut off at the end by ${(v.t + d - seconds).toFixed(1)} s`);
    if (d && next && v.t + d > next.t) issues.push(`The voice line “${v.say.slice(0, 40)}” runs into the next one by ${(v.t + d - next.t).toFixed(1)} s`);
  });
  if (total < -30) issues.push("It is very quiet");
  const gap = level.findIndex((d, i) => d < -55 && i > 0 && i < level.length - 2); if (gap > 0) issues.push(`It is silent at ${(gap / 2).toFixed(1)} s`);
  out.push(issues.length ? `Problems:\n${issues.map((x) => `- ${x}`).join("\n")}` : "No problems found.");
  return out.join("\n");
}
