// What every piece of Claude's work cost: one line each in usage.jsonl, next to the projects. Nothing is shown to the user yet,
// and nothing leaves this computer. `npm run usage` prints it. The file outlives a deleted project, so the past stays comparable.
//
// { at, ms, id, item, kind, what, end, model, input, write, read, output, cost, five, week }
//   item    the chat message it belongs to        what   message, again (sent back by the app), critic, ideas, link
//   write, read   what went into and came out of Claude's cache        cost   dollars at list price: a fair weight, not a bill
//   five, week    [share of the plan used before, after, when that window starts again]; the whole account, in steps of 1%
//   Numbers that could not be known are null, never 0.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { DATA } from "./config.ts";
import { appData } from "./system.ts";
import type { Limits, Past, Totals } from "../shared/types.ts";

type Count = "input" | "write" | "read" | "output";
type Spent = { [k in Count | "cost"]: number | null };
/** Whose work it was. */
export type About = { id: string | null; item?: string | null; kind?: string | null; what?: string };
type Share = [before: number | null, after: number, again: number] | null;
export type Row = About & Partial<Spent> & { at: number; ms?: number; end?: string; model?: string | null; five?: Share; week?: Share };

const COUNTS: Count[] = ["input", "write", "read", "output"];
const minus = (a: Totals, b: Totals | null | undefined) => Object.fromEntries(([...COUNTS, "cost"] as const).map((k) => [k, a[k] - (b?.[k] ?? 0)])) as Totals;
let plan: Limits["unifiedWindows"] | null = null; // the last that Claude said about the limits

const totals = (r: any): Totals | null => {
  const l = Object.values<Record<string, number>>(r?.modelUsage ?? {}), sum = (k: string) => l.reduce((n, u) => n + (u[k] ?? 0), 0);
  return l.length ? { input: sum("inputTokens"), write: sum("cacheCreationInputTokens"), read: sum("cacheReadInputTokens"), output: sum("outputTokens"), cost: r.total_cost_usd ?? sum("costUSD") } : null;
};
/**
 * What one run used. Claude counts a whole conversation: a run that continues one reports everything before it too.
 * @param session the conversation it continued, if any @param past { session, ...totals } as they were after the run before
 */
export function spent(result: any, session?: string | null, past?: Past | null): Spent {
  const all = totals(result), u = result?.usage, own: Record<Count, number> | undefined = u && { input: u.input_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 };
  const known = all && (!session || past?.session === session), d = known ? minus(all, session ? past : null) : null;
  // `usage` is this run alone, but empty when it was stopped, and without small helpers. Less than that cannot be right.
  if (d && COUNTS.every((k) => d[k] >= (own?.[k] ?? 0)) && d.cost >= 0) return { ...d, cost: Math.round(d.cost * 1e6) / 1e6 };
  return own && COUNTS.some((k) => own[k]) ? { ...own, cost: null } : { input: null, write: null, read: null, output: null, cost: null };
}

/** Listens to one run of Claude. @returns {line, done} */
export function meter(session?: string | null, past?: Past | null) {
  const at = Date.now(), was = plan; let result: any = null, now: Limits["unifiedWindows"] | null = null;
  const share = (k: "five_hour" | "seven_day"): Share => { const a = was?.[k], b = now?.[k]; return b ? [a && a.resetsAt === b.resetsAt ? a.utilization : null, b.utilization, b.resetsAt * 1000] : null; };
  return {
    line(m: any) { if (m?.type === "rate_limit_event" && m.rate_limit_info?.unifiedWindows) plan = now = m.rate_limit_info.unifiedWindows; else if (m?.type === "result") result = m; },
    done(end: string) {
      const all = totals(result), model = Object.entries<{ costUSD: number }>(result?.modelUsage ?? {}).sort((a, b) => b[1].costUSD - a[1].costUSD)[0]?.[0] ?? null;
      return { row: { at, ms: Date.now() - at, end, model, ...spent(result, session, past), five: share("five_hour"), week: share("seven_day") }, past: all && result.session_id ? { session: result.session_id, ...all } : null };
    },
  };
}
/** Counting must never get in the way of the work. */
export function record(about: About, row: object) { try { appendFileSync(join(DATA, "usage.jsonl"), `${JSON.stringify({ ...about, ...row })}\n`); } catch (e) { console.error("usage:", e.message); } }

export const rows = (dir = DATA): Row[] => { const p = join(dir, "usage.jsonl"); return existsSync(p) ? readFileSync(p, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }) : []; };
type Sum = Record<Count, number> & { id: string | null; kind?: string | null; items: Set<string | number>; at: number; cost: number | null; five: number | null; week: number | null };
/** Per project, newest first. The critic works inside a message, so its rise of the limits is already in there. */
export function projects(all: Row[]) {
  const by = new Map<string, Sum>();
  for (const r of all) {
    const k = r.id ?? "", p: Sum = by.get(k) ?? { id: r.id, kind: r.kind, items: new Set(), at: 0, input: 0, write: 0, read: 0, output: 0, cost: null, five: null, week: null };
    by.set(k, p); p.items.add(r.item ?? r.at); p.at = Math.max(p.at, r.at); for (const c of COUNTS) p[c] += r[c] ?? 0;
    if (r.cost !== null && r.cost !== undefined) p.cost = (p.cost ?? 0) + r.cost;
    if (!["critic", "ideas"].includes(r.what ?? "")) for (const w of ["five", "week"] as const) { const x = r[w]; if (x && x[0] !== null) p[w] = (p[w] ?? 0) + Math.max(0, x[1] - x[0]); }
  }
  return [...by.values()].map(({ items, ...p }) => ({ ...p, messages: items.size })).sort((a, b) => b.at - a.at);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`), pct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 100)}%`);
  const l = projects(rows(process.env.GHOSTWAND_DATA ?? join(appData(), "reels")));
  console.table(l.map((p) => ({ project: p.id ?? "(reading links)", kind: p.kind, messages: p.messages, written: k(p.output), read: k(p.input + p.write + p.read), "list price": p.cost === null ? "-" : `$${p.cost.toFixed(2)}`, "5 hours": pct(p.five), week: pct(p.week) })));
}
