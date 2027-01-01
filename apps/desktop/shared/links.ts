// Links as people write them in a sentence: "an ad for bodly.app", "like this one https://…".
const NOT = /\.(js|ts|tsx|jsx|mjs|css|html?|json|md|txt|pdf|png|jpe?g|webp|gif|svg|heic|mp4|mov|webm|mp3|wav|glb|zip)$/i;
export function links(text: unknown) {
  const out: string[] = [];
  for (const [m] of String(text ?? "").matchAll(/https?:\/\/[^\s<>"'“”]+|(?<![\w@.\/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"'“”]*)?/gi)) {
    const s = m.replace(/[.,;:!?)\]}]+$/, "");
    if (!/^https?:/i.test(s) && !s.includes("/") && NOT.test(s)) continue;
    try { const u = new URL(/^https?:/i.test(s) ? s : `https://${s}`); if (!u.username && u.hostname.includes(".") && !out.includes(u.href)) out.push(u.href); } catch { /* not a link */ }
  }
  return out;
}
const SOCIAL = /(^|\.)(instagram\.com|tiktok\.com|youtube\.com|youtu\.be|twitter\.com|x\.com|threads\.(net|com)|facebook\.com|fb\.watch|linkedin\.com|pinterest\.[a-z.]+|pin\.it|reddit\.com|vimeo\.com|dribbble\.com|behance\.net)$/i;
export const social = (href: string) => SOCIAL.test(new URL(href).hostname);
/** A whole site or an app's page is a product. A post, a video or a page deep inside a site is something to look at. */
export const isProduct = (href: string) => { const u = new URL(href); return /(^|\.)apps\.apple\.com$/.test(u.hostname) || (!social(href) && u.pathname.length < 2 && !u.search); };
const bare = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** The product a link belongs to, if it is known already. */
export const ownerOf = <T extends { name: string; link?: string }>(href: string, brands: T[]): T | undefined => { const u = new URL(href), host = u.hostname.replace(/^www\./, ""); return brands.find((b) => { try { const l = new URL(b.link ?? ""); return l.hostname.replace(/^www\./, "") === host && (!/apple\.com$/.test(host) || l.pathname === u.pathname); } catch { return false; } }) ?? (/apple\.com$/.test(host) ? undefined : brands.find((b) => bare(b.name) === bare(host.split(".").slice(0, -1).join("")))); };
