// Stands in for Claude Code in test/app.ts: draws the built-in example, looks at it and is content. It costs nothing and knows nothing.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2), after = (name: string) => args[args.indexOf(name) + 1], out = (m: object) => process.stdout.write(JSON.stringify(m) + "\n"), nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (args[0] === "auth") { out({ loggedIn: true, subscriptionType: "max" }); process.exit(); }
if (!args.includes("--append-system-prompt-file")) { out({ type: "result", is_error: false, result: "VERDICT: 9/10" }); process.exit(); }
writeFileSync(process.env.FAKE_LOG!, JSON.stringify({ rules: readFileSync(after("--append-system-prompt-file"), "utf8").length, file: after("--append-system-prompt-file"), args }));
const html = readFileSync(new URL("../server/example/option-1.html", import.meta.url), "utf8"), page = join(process.cwd(), "design", "option-1.html"), sheet = join(process.cwd(), "preview", "option-1.png");
const use = async (id: string, name: string, input: object, work = () => "ok") => { out({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } }); out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: work() }] } }); };
out({ type: "system", subtype: "init", session_id: "fake" });
if (!args.includes("--resume")) {
  await use("w1", "Write", { file_path: page, content: html }, () => { writeFileSync(page, html); return "ok"; });
  // The app takes a picture of it, and keeps a small copy of what was looked at.
  for (let i = 0; i < 300; i++) { try { readFileSync(sheet); break; } catch { await nap(200); } }
  await use("r1", "Read", { file_path: sheet }); await nap(1500);
}
out({ type: "result", is_error: false, result: "Here it is.", session_id: "fake" });
