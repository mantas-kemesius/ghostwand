// The colleagues of the designer. The strategist judges ideas before anything is drawn, the critic the finished work.
// A fresh pair of eyes. Whoever made a design sees what they meant; this one only sees the picture, as a stranger would.
import { cleanEnv } from "./claude.ts";
import { startClaude } from "./system.ts";
import { meter } from "./usage.ts";
import type { Brand } from "../shared/types.ts";

/** Which model answers, and who hears what it cost. */
type Who = { model?: string; spent?: (row: object) => void };
type Pitch = { asked: string; goal: string; ideas: string[]; kit: Brand; video?: boolean };

const ASK = (asked: string, moving: boolean, timing: string) => `You are a hard-to-please creative director who judges ads for a living. You did not make this one and know nothing about it but the picture${moving ? "s of one short video: first six moments in order as a Story, then the middle and the end of each other size," : ", the same ad in its sizes,"} and what the client asked for.

The client asked: "${asked}"

Look as a stranger who scrolls past on a phone. Judge the picture, not the intention. Be concrete and blunt, never kind out of politeness. A tidy layout with no idea in it is a fail. So is one where the picture only repeats the words, where the drawn thing looks broken, clumsy or unlike what it should be, where pieces of an app's interface float about, or that could be for any product. Look hard at the words too: cramped lines, text touching or crowding other things, uneven margins, a name or line that floats somewhere without a reason, in any of the sizes. With one of these it gets 6 at most, however good the idea is.

${moving ? `It is a video, so judge it as one. The first moment must make someone stop, without waiting for a word or a thing to arrive. Something has to happen that a still could not show: a turn, a reaction, a payoff, not parts sliding or fading in. At the payoff nothing may cover the thing it is about. Every line must stay long enough to read, and the end must hold as a finished picture. A video that is only a still with moving parts gets 6 at most. A flash or a blur in passing is no fault.\n\nMeasured on the whole video:\n${timing}\n\n` : ""}Answer in plain text, exactly these lines, each one short:
SEES: what is in the picture, in a few words, as someone would tell a friend
GETS: what they think it wants to say after one second
STOPS: yes or no, and why
LAYOUT: is there air around the words, do they share an edge, is anything stray or cramped, and in which size
WORST: the one thing that hurts it most
BLOCKS: what must be put right before this could be posted today under a real company's name: a drawing that looks broken or cannot be recognised, words that are unreadable, crowded, misplaced or misspelled, a size that looks unfinished. Only real faults, with the size, not taste. Otherwise the single word "nothing"
FIX: the change that would help most. If the idea itself is weak, say "New idea needed" and why
VERDICT: 1 to 10, where 5 is what a template makes, 8 is what a good studio would show its client`;

const PITCH = ({ asked, goal, ideas, kit, video }: Pitch) => `You decide which ideas get made at a small studio known for ${video ? "short videos" : "social media ads"} people send to their friends. A designer brings you ideas. You did not have them, and you say no easily.

The client asked: "${asked}"
Product: ${kit.name}. ${kit.about}
Who it is for: ${kit.audience || "work it out from the product"}
${kit.plan ? `What is known about promoting it:\n${kit.plan}\n` : ""}May be claimed: ${kit.claims || "only what the client said"}
Never: ${kit.avoid || "-"}
It has to ${goal === "followers" ? "make people follow the account: worth watching for someone who will never buy, and the first of a series" : "make people want to try or buy it: their own moment, a way out, one true reason, the name and the next step"}.

The ideas:
${ideas.map((x, i) => `${i + 1}. ${x}`).join("\n")}

Ask of each: would a stranger get it in one second with the sound off? Is it about their life or about the app? Have they seen it a hundred times? Does the picture say something the words do not? Can it be drawn well with simple, bold shapes, without real people or photos?${video ? " Does something happen, with a surprise, that a still could not show?" : ""}
The designer draws everything alone, so keep it to one hero and at most two more things.

Answer in plain text, exactly these lines, short and concrete:
PICK: the number, and why this one stops people. If none is good enough, a better one of your own
FIRST: what is on screen in the very first frame, and the words with it (at most 5)
${video ? "TURN: what happens, at about which second, and why nobody expects it\n" : ""}PAYOFF: the picture that stays in the head, and the words with it (at most 6)
END: the last words: what to do or where, with the product's name
WATCH OUT: the one thing that will go wrong when drawing this, and how to avoid it${video ? "\nBEATS: a timeline of 6 to 8 seconds in 4 to 6 steps. Something is alive in every second, and the last words have about 2 seconds" : ""}`;
/** Judges ideas before they are drawn. @returns {done: Promise<string>, stop} */
export const strategist = ({ model, spent, ...x }: Pitch & Who) => think([{ type: "text", text: PITCH({ ...x, asked: String(x.asked).replace(/\s+/g, " ").slice(0, 1200) }) }], model, spent, "The strategist could not answer. Choose the best idea yourself.");

/** @param pics base64 jpegs @returns {done: Promise<string>, stop} */
export const critic = ({ asked, pics, moving, timing = "", model, spent }: { asked: string; pics: string[]; moving: boolean; timing?: string } & Who) => think([...pics.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: ASK(String(asked).replace(/\s+/g, " ").slice(0, 1200), moving, timing) }], model, spent, "The critic could not answer. Judge it yourself, just as hard.");

/** One question to a Claude that knows nothing else and has no tools. */
function think(content: object[], model: string | undefined, spent: Who["spent"], sorry: string) {
  const count = meter();
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "", "--strict-mcp-config", "--no-chrome", "--no-session-persistence", "--tools", "", "--effort", "medium", ...(model ? ["--model", model] : [])];
  const child = startClaude(args, { env: cleanEnv(), stdio: ["pipe", "pipe", "ignore"] });
  const done = new Promise<string>((ok, no) => {
    let out = "";
    const late = setTimeout(() => { child.kill("SIGKILL"); no(new Error(sorry)); }, 120_000);
    child.stdout.on("data", (d) => (out += d));
    child.stdin.on("error", () => {});
    child.on("error", (e) => { clearTimeout(late); no(e); });
    child.on("close", () => {
      clearTimeout(late);
      const said = out.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }), r = said.find((m) => m?.type === "result");
      said.forEach(count.line); spent?.(count.done(!r ? "stopped" : r.is_error ? "error" : "ok").row);
      if (r && !r.is_error && r.result) ok(r.result.trim().slice(0, 3000)); else no(new Error(sorry));
    });
  });
  child.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
  return { done, stop: () => child.kill("SIGKILL") };
}
