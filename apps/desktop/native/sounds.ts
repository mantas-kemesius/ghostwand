// Makes web/sfx/*.wav from nothing but arithmetic, so they are free to use anywhere. Run again after changing one.
import { writeFileSync } from "node:fs";
const R = 48000, T = Math.PI * 2;
let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
/** Noise through a band that moves: `freq(t)` is its center, `q` how narrow. */
const band = (freq: (t: number) => number, q: number) => { let lo = 0, bd = 0; return (t: number) => { const f = 2 * Math.sin((Math.PI * Math.min(freq(t), 9000)) / R); lo += f * bd; const hi = rnd() - lo - q * bd; bd += f * hi; return bd; }; };
const make = (name: string, len: number, fn: (t: number) => number, peak = 0.8) => {
  const n = Math.round(len * R), x = Float64Array.from({ length: n }, (_, i) => fn(i / R));
  for (let i = 0; i < 400; i++) x[n - 1 - i] *= i / 400;
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round((v / top) * peak * 32767), 44 + i * 2));
  writeFileSync(new URL(`../web/sfx/${name}.wav`, import.meta.url), b);
};
const sweep = (f0: number, f1: number, len: number) => { let p = 0; return (t: number) => Math.sin((p += (T * (f0 * (f1 / f0) ** Math.min(1, t / len))) / R)); };
{ const n = band((t) => 300 + 3800 * Math.sin(Math.PI * Math.min(1, t / 0.45)) ** 2, 0.5); make("whoosh", 0.45, (t) => n(t) * Math.sin((Math.PI * t) / 0.45) ** 2); }
{ const o = sweep(320, 900, 0.05); make("pop", 0.14, (t) => o(t) * Math.min(1, t * 900) * Math.exp(-t * 32)); }
{ const n = band(() => 3200, 0.7); make("click", 0.06, (t) => n(t) * Math.exp(-t * 170) + 0.5 * Math.sin(T * 1800 * t) * Math.exp(-t * 260)); }
make("ding", 1.3, (t) => Math.min(1, t * 600) * (Math.sin(T * 1318.5 * t) * Math.exp(-t * 4) + 0.5 * Math.sin(T * 2637 * t) * Math.exp(-t * 6) + 0.25 * Math.sin(T * 3951 * t) * Math.exp(-t * 9)), 0.6);
{ const n = band((t) => 400 + 5200 * (t / 1.5) ** 2, 0.35), o = sweep(140, 620, 1.5); make("riser", 1.5, (t) => (n(t) + 0.35 * o(t)) * (t / 1.5) ** 2.2); }
{ const o = sweep(120, 36, 0.35), n = band(() => 220, 0.8); make("boom", 1.1, (t) => Math.min(1, t * 400) * (o(t) * Math.exp(-t * 4.2) + 0.5 * n(t) * Math.exp(-t * 14)), 0.9); }
{ const n = band(() => 4200, 0.8); make("shutter", 0.2, (t) => n(t) * (Math.exp(-t * 130) + (t > 0.075 ? 0.8 * Math.exp(-(t - 0.075) * 90) : 0))); }
