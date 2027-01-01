// What Claude is doing in detail, in words: what it is writing this moment, and what a check found.
import { SIZES } from "../shared/sizes.ts";

const plain = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&[#\w]+;/g, "").replace(/\s+/g, " ").trim();
const short = (s: string, n = 44) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** What the end of a half-written page is about. */
export function writing(html: string) {
  const lines = html.split("\n").length, count = lines > 1 ? `${lines} lines` : "", say = (what: string) => [what, count].filter(Boolean).join(" · ");
  const script = html.lastIndexOf("<script"), style = html.lastIndexOf("<style");
  if (script > html.lastIndexOf("</script")) {
    const s = html.slice(script);
    if (/^<script[^>]*data-timeline/.test(s)) return say("Planning the scenes");
    if (/^<script[^>]*data-sound/.test(s)) return say(/"voice"\s*:/.test(s) ? "Writing the spoken lines" : "Writing the music");
    const id = [...s.matchAll(/"id"\s*:\s*"([^"]+)"/g)].at(-1)?.[1];
    return say(id ? `Building “${id.replace(/[-_]/g, " ")}”` : "Setting up the scene");
  }
  if (style > html.lastIndexOf("</style")) {
    const css = html.slice(style), part = [...css.matchAll(/@keyframes\s+([\w-]+)|[.#]([a-z][\w-]*)[^{};]*\{/gi)].at(-1), name = (part?.[1] ?? part?.[2])?.replace(/[-_]/g, " ");
    return say(!name || name.length < 3 ? (part?.[1] ? "Timing the movement" : "Choosing type, colors and layout") : `${part?.[1] ? "Timing" : "Styling"} “${name}”`);
  }
  const body = html.indexOf("<body");
  if (body < 0) return say("Starting the page");
  const whole = html.slice(body, html.lastIndexOf(">") + 1).replace(/<(style|script)[\s\S]*?<\/\1>/g, "");
  const last = [...whole.matchAll(/data-asset="([^"]+)"|>([^<>]*[\p{L}][^<>]*)</gu)].at(-1);
  if (last?.[1]) return say(`Drawing “${last[1].replace(/[-_]/g, " ")}”`);
  return say(last && plain(last[2]).length > 1 ? `Placing “${short(plain(last[2]))}”` : "Putting it together");
}

/** The outcome of a check in a few lines, without the numbers only Claude needs. Nothing when there is nothing to say. */
export function found(name: string, path: string, text: string): string[] {
  const tool = /^mcp__studio__(\w+)$/.exec(name)?.[1], lines = text.split("\n").map((l) => l.replace(/^\s*\d+[\t→]/, "").trim()).filter(Boolean);
  if (/\/preview\/option-\d+\.txt$/.test(path)) {
    if (/^No problems/.test(lines[0] ?? "")) return ["Nothing cut off, overlapping or too small"];
    // The same mistake in several sizes is one line.
    const by: Map<string, string[]> = new Map();
    for (const l of lines) { const [, ratio, what] = /^(\d+:\d+): (.*)$/.exec(l) ?? [null, "", l]; by.set(what, [...(by.get(what) ?? []), Object.values(SIZES).find((z) => z.ratio === ratio)?.name].filter((x) => !!x) as string[]); }
    const all = [...by].map(([what, sizes]) => `${short(what, 140)}${sizes.length ? ` (${sizes.join(", ")})` : ""}`);
    return all.length > 5 ? [...all.slice(0, 4), `And ${all.length - 4} more`] : all;
  }
  if (tool === "open_link") return lines[0] ? [short(lines[0], 140)] : [];
  if (tool === "pitch") return lines.filter((l) => /^(PICK|FIRST|TURN|PAYOFF):/.test(l)).map((l) => short(l.replace(/^PICK: */, "Choice: ").replace(/^FIRST: */, "First frame: ").replace(/^TURN: */, "Turn: ").replace(/^PAYOFF: */, "Payoff: "), 220));
  if (tool === "critique") return lines.filter((l) => /^(GETS|WORST|VERDICT):/.test(l)).map((l) => short(l.replace(/^GETS: */, "First impression: ").replace(/^WORST: */, "Weakest point: ").replace(/^VERDICT: *(\d+)(\/10)?.*$/, "Mark: $1 of 10"), 180));
  if (tool === "motion") return lines.filter((l) => !/^Movement each/.test(l)).map((l) => l.replace(/ Fine for reading, dull otherwise\.$/, "").replace(/: right for a hard cut, a mistake otherwise\.$/, "."));
  if (tool === "listen") return lines.filter((l) => !/^(Loudness each|Bars start)/.test(l)).map((l) => l.replace(/ One beat is .*$/, "")).slice(0, 5).map((l) => short(l, 160));
  if (tool === "record_voice") return lines.slice(0, 5).map((l) => l.replace(/(”\s[\d.]+ s):.*$/, "$1").replace(/ Tell the user .*$/, ""));
  return [];
}
