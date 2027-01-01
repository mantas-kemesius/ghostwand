// The voice that comes with the computer, for when there is no ElevenLabs key: `say` on a Mac, the speech of Windows, espeak-ng on Linux.
import { rmSync } from "node:fs";

import { ears, run } from "./media.ts";
import { MAC, WINDOWS } from "./system.ts";
import type { Word } from "../shared/types.ts";

const SILLY = /^(Albert|Bad|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Fred|Good|Grand|Jester|Junior|Organ|Superstar|Ralph|Trinoids|Whisper|Zarvox|Kathy|Rocko|Eddy|Flo|Reed|Sandy|Shelley)/;
/** Windows tells where in the text it is at which time. What is said arrives in the environment, so nothing in it can become a command.
 * It stops listening before the voice is closed, or PowerShell ends with code 5 although all was said.
 * What goes wrong is written as one plain line: PowerShell's own report is XML, with its progress last. */
const WINDOWS_SAYS = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $s.SelectVoiceByHints('NotSet', 'NotSet', 0, [Globalization.CultureInfo]$env:SAY_LANG) } catch {}
$s.Rate = [int]$env:SAY_RATE
$s.SetOutputToWaveFile($env:SAY_TO)
Register-ObjectEvent -InputObject $s -EventName SpeakProgress -SourceIdentifier word
$s.Speak($env:SAY_TEXT)
$s.SetOutputToNull()
Start-Sleep -Milliseconds 200
Get-Event -SourceIdentifier word -ErrorAction SilentlyContinue | ForEach-Object { 'AT {0} {1}' -f $_.SourceEventArgs.CharacterPosition, [int]$_.SourceEventArgs.AudioPosition.TotalMilliseconds }
Unregister-Event -SourceIdentifier word
$s.Dispose()
} catch { [Console]::Error.WriteLine('Error: ' + $_.Exception.Message); exit 1 }`;

/** Joins the times Windows gives (character → ms) with the words as they are written. Nothing when a word is missing. */
export function wordsAt(say: string, out: string, total: number): Word[] | null {
  const at = [...out.matchAll(/^AT (\d+) (\d+)/gm)].map((m) => [Number(m[1]), Number(m[2]) / 1000]), words: Word[] = [];
  for (const m of say.matchAll(/\S+/g)) { const hit = at.find(([c]) => c >= m.index && c < m.index + m[0].length); if (!hit) return null; words.push({ text: m[0], start: hit[1], end: total }); }
  words.forEach((w, i) => { if (words[i + 1]) w.end = Math.max(w.start, words[i + 1].start); });
  return words.every((w, i) => !i || w.start >= words[i - 1].start) ? words : null;
}

/** @param to a .wav file @param lang such as en-US @returns a function that gives the words with their times, or null when nobody knows them */
export async function sayPlainly(say: string, to: string, lang: string, speed: number): Promise<(total: number) => Promise<Word[] | null>> {
  if (MAC) {
    const code = lang.replace("-", "_"), name = /^(.+?)\s{2,}/.exec((await run("say", ["-v", "?"])).split("\n").find((l) => l.includes(` ${code} `) && !SILLY.test(l)) ?? "")?.[1], raw = `${to}.aiff`;
    await run("say", [...(name ? ["-v", name] : []), "-r", String(Math.round(174 * speed)), "-o", raw, say]);
    await level(raw, to);
    return async () => { const heard = JSON.parse(await ears("words", to, lang).catch(() => "[]")), w = say.split(" "); return heard.length === w.length ? heard.map((x: Word, j: number) => ({ ...x, text: w[j] })) : null; };
  }
  const raw = `${to}.raw.wav`;
  if (WINDOWS) {
    const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS_SAYS, "utf16le").toString("base64")], { env: { ...process.env, SAY_TEXT: say, SAY_TO: raw, SAY_LANG: lang, SAY_RATE: String(Math.round((speed - 1) * 10)) }, timeout: 60_000 });
    await level(raw, to);
    return async (total: number) => wordsAt(say, out, total);
  }
  const args = ["-v", /^(en-(us|gb)|pt-br)$/i.test(lang) ? lang.toLowerCase() : lang.split("-")[0], "-s", String(Math.round(165 * speed)), "-w", raw, "--", say];
  await run("espeak-ng", args).catch((e) => { if (/ENOENT/.test(e.message)) return run("espeak", args); throw e; }).catch((e) => { throw /ENOENT/.test(e.message) ? Object.assign(new Error("This computer has no voice to read the lines. The user can install the package espeak-ng, or add an ElevenLabs key under Settings. Until then the video works without a spoken voice."), { status: 400 }) : e; });
  await level(raw, to);
  return async () => null;
}
const level = (from: string, to: string) => run("ffmpeg", ["-v", "error", "-y", "-i", from, "-af", "loudnorm=I=-16:TP=-1.5", "-ar", "48000", "-ac", "1", to]).finally(() => rmSync(from, { force: true }));
