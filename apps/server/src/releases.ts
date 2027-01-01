import { parse } from "./version.ts";

export type Release = { version: string; date: string; notes: string; url: string; /** file name → where to get it */ files: Record<string, string> };
type Raw = { tag_name: string; draft: boolean; prerelease: boolean; published_at: string | null; body: string | null; html_url: string; assets: { name: string; browser_download_url: string; state: string }[] };

/** What the server is told: `vars` in wrangler.jsonc, and secrets. */
export type Env = { /** the repository whose releases are offered, as owner/name */ REPO: string; /** can read public repositories */ GITHUB_TOKEN?: string; /** for tests */ GITHUB_API_URL?: string };

const FRESH = 5 * 60_000;
let kept: { at: number; list: Release[] } | null = null;

export function read(raw: Raw[]): Release[] {
  return raw.filter((r) => !r.draft && !r.prerelease && r.published_at && parse(r.tag_name)).map((r) => ({
    version: r.tag_name.replace(/^v/, ""), date: r.published_at!, notes: r.body ?? "", url: r.html_url,
    files: Object.fromEntries(r.assets.filter((a) => a.state === "uploaded").map((a) => [a.name, a.browser_download_url])),
  })).sort((a, b) => { const x = parse(a.version)!, y = parse(b.version)!; return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
}

/** Every published version, newest first. Kept for five minutes, here and in Cloudflare's cache, which its other copies of this server share. When GitHub does not answer, what was known before still counts. */
export async function releases(env: Env): Promise<Release[]> {
  if (kept && Date.now() - kept.at < FRESH) return kept.list;
  try {
    const r = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}/repos/${env.REPO}/releases?per_page=30`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "ghostwand-server", ...(env.GITHUB_TOKEN && { Authorization: `Bearer ${env.GITHUB_TOKEN}` }) },
      signal: AbortSignal.timeout(8000),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 300, "300-599": 0 } },
    } as RequestInit);
    // No repository yet, or not public: there is nothing to offer.
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    kept = { at: Date.now(), list: read((await r.json()) as Raw[]) };
    return kept.list;
  } catch (e) {
    if (kept) return kept.list;
    throw e;
  }
}

/** The first line of the notes that says something, without Markdown: what the banner in the app shows. */
export function summary(notes: string): string {
  const line = notes.replace(/<!--[\s\S]*?-->/g, "").split("\n").map((l) => l.replace(/^[\s#>*-]+/, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "").trim()).find((l) => l && !/^(what'?s changed|full changelog)/i.test(l)) ?? "";
  return line.length > 160 ? `${line.slice(0, 157).replace(/\s+\S*$/, "")}…` : line;
}
