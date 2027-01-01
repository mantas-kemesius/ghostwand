// What the app's parts tell each other: projects, products and the chat. The server writes these, the page shows them.
import type { Change } from "./change.ts";
import type { ImageDoc } from "./diff-image.ts";
import type { Step } from "./steps.ts";

export type Size = "square" | "portrait" | "story" | "wide";
export type Version = { n: number; from?: number; label: string; by: "you" | "claude"; at: number };
/** One opinion about a design, kept with its product. */
export type Opinion = { key: string; like: boolean; why: string; headline: string; at?: number };
export type Brand = { id: string; name: string; about: string; claims: string; avoid: string; style: string; colors: string[]; pictures: string[]; models: string[]; drawings: string[]; ideas?: string[]; link?: string; audience?: string; plan?: string; accounts?: string; inspiration: string[]; voice?: string; taste?: Opinion[] };
export type Setup = { installed: boolean; signedIn: boolean; plan?: string; ffmpeg?: boolean };
/** Something the user clicked in an ad: the element at `path` (child numbers from the body). No path: the whole option. */
export type El = { option: string; label: string; text: string; html: string; path?: number[] };
export type At = { el?: El | null };
export type Theme = "system" | "light" | "dark";
/** A project, as the page gets it. */
export type Draft = { id: string; kind: "image"; brand: string; title: string; from: string; createdAt: number; updatedAt: number; current: number; versions: Version[]; model: string; working: boolean; doing?: string; news?: "" | "done" | "error" | "limit"; saved: { name: string; version: number } | null;
  video?: boolean; settled?: boolean; exports?: Record<string, { at: number; state: "same" | "changed" }>; marks?: Record<string, { like: boolean; why: string }> };
/** A file that was exported, and where it went. */
export type Made = { file: string; label?: string; at: number };
/** What a conversation with Claude had used up so far. See server/usage.ts. */
export type Totals = { input: number; write: number; read: number; output: number; cost: number };
export type Past = Totals & { session: string };
/** A project, as it is on disk: data/<id>/meta.json. */
export type Meta = Omit<Draft, "working" | "doing" | "exports" | "marks"> & { session: string | null; seen?: number; folder?: string; lang?: string; spent?: Past; made?: Made[]; exports?: Record<string, { at: number; mark: string }>; marks?: Record<string, { mark: string; like: boolean; why: string }> };
export type ChatItem = {
  id: string; role: "you" | "claude"; text: string; at: number; state: "sent" | "queued" | "working" | "done" | "stopped" | "error";
  el?: El | null; ms?: number; usual?: number; steps?: Step[]; changes?: Change[]; version?: number | null; error?: string; why?: "setup" | "limit" | "busy" | "offline" | "other"; detail?: string; note?: string;
};
export type FullImage = { draft: Draft; chat: ChatItem[]; brand: Brand | null; file: ImageDoc };
export type Job = { kind: "voice" | "export"; state: "on" | "done" | "error"; progress?: number; waiting?: false | "memory" | "disk" | "download"; count?: number; error?: string };
/** A newer version of the app. `manual`: it has to be downloaded by hand. */
export type Update = { state: "ready" | "manual"; version: string; notes: string; /** It needs the password, so it never installs by itself. */ asks?: boolean };
/** How much of the Claude plan is used. */
export type Window = { utilization: number; resetsAt: number };
export type Limits = { unifiedWindows?: Partial<Record<"five_hour" | "seven_day", Window>> };
/** A recorded line: its sound file, and when each word is said. */
export type Word = { text: string; start: number; end: number };
export type Take = { file: string; duration: number; words: Word[]; studio: boolean; how?: string };
/** A public page, as the hidden window saw it. */
export type Picture = { src: string; alt?: string; w: number; h: number; near?: string; svg?: string; icon?: boolean; logo?: boolean };
export type Page = { title: string; description: string; text: string; colors: string[]; images: Picture[]; links?: string[]; looks?: string[] };

// ---- Between the app (desktop/main.ts) and its server ----
type Ask = { key: number; url: string; width: number; height: number };
export type ShotAsk = Ask & { type: "shot"; check?: boolean; moments?: number; fine?: number; jpeg?: boolean };
export type StudyAsk = Ask & { type: "study"; times: (number | null)[]; area?: number[] | null; motion?: boolean };
export type FilmAsk = Ask & { type: "film"; out: string; sound: boolean };
export type VisitAsk = { type: "visit"; key: number; url: string; look: number };
export type ToApp = ShotAsk | StudyAsk | FilmAsk | VisitAsk | { type: "install" } | { type: "reload" } | { type: "theme"; theme: Theme } | { type: "show"; file: string; inFolder: boolean };
/** What was found wrong in a design. */
export type Fault = { kind: string; text: string };
export type Study = { seconds: number; pics: string[]; motion: number[]; step: number };
