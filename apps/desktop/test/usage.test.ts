import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.GHOSTWAND_DATA = mkdtempSync(join(tmpdir(), "ghostwand-usage-"));
const { meter, projects, record, rows, spent } = await import("../server/usage.ts");
// As Claude Code 2.1.358 reports it: `usage` is the run, `modelUsage` and the price the whole conversation.
const said = (own: number[], all: number[], cost: number) => ({ type: "result", session_id: "s1", total_cost_usd: cost, usage: { input_tokens: own[0], cache_creation_input_tokens: own[1], cache_read_input_tokens: own[2], output_tokens: own[3] }, modelUsage: { m: { inputTokens: all[0], cacheCreationInputTokens: all[1], cacheReadInputTokens: all[2], outputTokens: all[3], costUSD: cost } } });
const first = said([2, 644, 3364, 426], [1215, 644, 3364, 446], 0.000507), next = said([2, 457, 4007, 4], [1217, 1101, 7371, 450], 0.000641), past = { session: "s1", input: 1215, write: 644, read: 3364, output: 446, cost: 0.000507 };

test("a message that continues a conversation counts only itself", () => {
  assert.deepEqual(spent(first), { input: 1215, write: 644, read: 3364, output: 446, cost: 0.000507 });
  assert.deepEqual(spent(next, "s1", past), { input: 2, write: 457, read: 4007, output: 4, cost: 0.000134 });
});
test("what cannot be known is not made up", () => {
  const own = { input: 2, write: 457, read: 4007, output: 4, cost: null };
  assert.deepEqual(spent(next, "s1", undefined), own); // a conversation from before counting began
  assert.deepEqual(spent(next, "s1", { ...past, output: 9999 }), own); // Claude forgot its totals
  assert.equal(spent(null).output, null);
  assert.equal(spent(said([0, 0, 0, 0], [1, 1, 1, 50], 0.1), "s1", undefined).output, null);
});
test("a stopped message still counts", () => assert.equal(spent(said([0, 0, 0, 0], [1300, 700, 4000, 900], 0.002), "s1", past).output, 454));
test("limits before and after, and the critic is not counted twice", () => {
  const plan = (five: number, reset = 9) => ({ type: "rate_limit_event", rate_limit_info: { unifiedWindows: { five_hour: { utilization: five, resetsAt: reset }, seven_day: { utilization: 0.5, resetsAt: 99 } } } });
  const go = (what: string, five: number, reset?: number) => { const m = meter(); m.line(plan(five, reset)); m.line(first); const r = m.done("ok"); record({ id: "a", item: "i", kind: "video", what }, r.row); return r; };
  assert.deepEqual(go("message", 0.1).row.five, [null, 0.1, 9000]);
  const r = go("message", 0.13); assert.deepEqual(r.row.five, [0.1, 0.13, 9000]); assert.equal(r.past?.output, 446);
  go("critic", 0.14); assert.equal(go("again", 0.02, 20).row.five?.[0], null); // a new window
  const [p] = projects(rows()); assert.equal(p.messages, 1); assert.equal(p.output, 446 * 4); assert.equal(Math.round(p.five! * 100), 3);
});
