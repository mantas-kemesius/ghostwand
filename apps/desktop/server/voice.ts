// The voice of a project: ElevenLabs when there is a key, the computer's own voice otherwise. Every line is recorded once and kept: data/<id>/voice/{takes.json, *.wav}.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as brands from "./brands.ts";
import { DATA } from "./config.ts";
import { probe, run } from "./media.ts";
import { sayPlainly } from "./plain-voice.ts";
import * as store from "./store.ts";
import { swap } from "./system.ts";
import type { Take, Word } from "../shared/types.ts";

type Letters = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
/** How lines should sound. What is left out stays as it was. */
type How = { only?: string[]; again?: boolean; voice?: unknown; name?: unknown; stability?: unknown; style?: unknown; speed?: unknown };

const bad = (m: string, status = 400) => Object.assign(new Error(m), { status }), ENV = join(DATA, ".env"), API = process.env.ELEVENLABS_URL ?? "https://api.elevenlabs.io";
const FIRST = { voice: "JBFqnCBsd6RMkjVDRZzb", name: "George" };
/** Calm and even at 1, free and lively at 0. */
export const USUAL = { stability: 0.45, style: 0.25, speed: 1.05 };

function key() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  try { return /^ELEVENLABS_API_KEY=["']?([^"'\s]+)/m.exec(readFileSync(ENV, "utf8"))?.[1]; } catch { return undefined; }
}
export const ready = () => !!key();
async function ask(path: string, body?: object, k = key()): Promise<any> {
  if (!k) throw bad("There is no ElevenLabs key yet. The user can add one under Settings, Studio voice.");
  const res = await fetch(API + path, { method: body ? "POST" : "GET", headers: { "xi-api-key": k, "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  if (res.ok) return res.json();
  const why = await res.text().catch(() => "");
  if (/quota_exceeded/.test(why)) throw bad("Your ElevenLabs credits are used up.");
  if (res.status === 401) throw bad("ElevenLabs does not accept this key.");
  throw new Error(`ElevenLabs answered ${res.status}: ${why.slice(0, 200)}`);
}
/** Kept in the file only this user can read; the key is never sent back to the page. An empty one removes it. */
export async function setKey(given: unknown) {
  const k = String(given ?? "").trim();
  if (k && !/^[\w-]{10,200}$/.test(k)) throw bad("That does not look like an ElevenLabs key");
  if (k) await ask("/v2/voices?page_size=1", undefined, k);
  const rest = existsSync(ENV) ? readFileSync(ENV, "utf8").split("\n").filter((l) => l.trim() && !/^ELEVENLABS_API_KEY=/.test(l)) : [];
  writeFileSync(`${ENV}.tmp`, [...rest, ...(k ? [`ELEVENLABS_API_KEY=${k}`] : [])].join("\n") + "\n", { mode: 0o600 });
  swap(`${ENV}.tmp`, ENV);
}
/** The voices in the user's account, for Claude to choose from. */
export async function voices(search = "") {
  const r = await ask(`/v2/voices?page_size=60${search ? `&search=${encodeURIComponent(search)}` : ""}`);
  return (r.voices ?? []).map((v: any) => ({ id: v.voice_id, name: v.name, about: [...Object.values(v.labels ?? {}), v.description].filter(Boolean).join(", ").slice(0, 200) }));
}

const evenly = (say: string, total: number) => { const w = say.split(" "), size = (x: string) => x.length + 2 + (/[,.!?:;]$/.test(x) ? 3 : 0), sum = w.reduce((s, x) => s + size(x), 0); let t = 0.05; return w.map((text) => { const len = (size(text) / sum) * Math.max(0.1, total - 0.15), o = { text, start: t, end: t + len }; t += len; return o; }); };
export function fromLetters(a: Letters) {
  const words: Word[] = []; let cur: Word | null = null;
  a.characters.forEach((ch, k) => { if (/\s/.test(ch)) return void (cur = null); if (!cur) words.push((cur = { text: "", start: a.character_start_times_seconds[k], end: 0 })); cur.text += ch; cur.end = a.character_end_times_seconds[k]; });
  return words;
}
const within = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Records what is not recorded yet. A line is done again only when it should sound different, or when asked. @param how {voice, stability, style, speed}: this time only, except the voice, which stays with the product. */
export async function speak(id: string, all: string[], { only, again = false, ...how }: How = {}) {
  const studio = ready(), m = store.meta(id), folder = join(store.dir(id), "voice"), told = Object.values(how).some((v) => v !== undefined);
  mkdirSync(folder, { recursive: true });
  const mine: Partial<brands.Voice> = brands.voice(m.brand) ?? {}, who = how.voice ? { voice: String(how.voice), name: String(how.name ?? "") } : mine.voice ? { ...mine, voice: mine.voice, name: mine.name ?? "" } : FIRST;
  if (!/^\w{6,60}$/.test(who.voice)) throw bad("That is not the id of a voice");
  const set = { stability: within(how.stability, 0, 1, mine.stability ?? USUAL.stability), style: within(how.style, 0, 1, mine.style ?? USUAL.style), speed: within(how.speed, 0.7, 1.2, mine.speed ?? USUAL.speed) };
  const made: (Omit<Take, "file"> & { say: string })[] = [];
  for (const [i, say] of all.entries()) {
    const old = store.voices(id)[say], picked = !only?.length || only.includes(say), as = studio ? `${who.voice} ${set.stability} ${set.style} ${set.speed}` : `mac ${set.speed}`;
    if (!picked || made.some((x) => x.say === say)) continue;
    // A plain voice gives way to a studio voice once there is a key. A finished studio take stays, unless told otherwise.
    if (old && !again && (told ? old.how === as : old.studio || !studio)) continue;
    const base = `${createHash("sha1").update(`${say} ${as} ${again ? Date.now() : ""}`).digest("hex").slice(0, 12)}-${studio ? "studio" : "draft"}`, wav = join(folder, `${base}.wav`);
    let words: Word[] | undefined, times: ((total: number) => Promise<Word[] | null>) | undefined;
    if (studio) {
      const b = await ask(`/v1/text-to-speech/${who.voice}/with-timestamps?output_format=mp3_44100_128`, { text: say, previous_text: all[i - 1], next_text: all[i + 1], model_id: "eleven_multilingual_v2", voice_settings: { stability: set.stability, similarity_boost: 0.8, style: set.style, speed: set.speed } }), mp3 = join(folder, `${base}.mp3`);
      writeFileSync(mp3, Buffer.from(b.audio_base64, "base64"));
      await run("ffmpeg", ["-v", "error", "-y", "-i", mp3, "-ar", "48000", "-ac", "1", wav]); rmSync(mp3);
      if (b.alignment) words = fromLetters(b.alignment);
    } else {
      times = await sayPlainly(say, wav, m.lang || "en-US", set.speed);
    }
    const duration = Number((await probe(wav)).format.duration);
    words ??= (await times?.(duration)) ?? evenly(say, duration);
    writeFileSync(join(folder, "takes.json"), JSON.stringify({ ...store.voices(id), [say]: { file: `${base}.wav`, duration, words, studio, how: as } }));
    made.push({ say, duration, words, studio });
  }
  // What was chosen for one line stays with that line; what was chosen for all of them is how this product sounds.
  if (studio && told && !only?.length) brands.setVoice(m.brand, { ...who, ...set });
  return made;
}
